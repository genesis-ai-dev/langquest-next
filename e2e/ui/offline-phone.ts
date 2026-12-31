// A teammate's phone that has worked with no internet since it was last synced, and the backup it saves
// (docs/backups.md). A browser saves no backup, so the web tests and the films of "Upload a backup" need a phone's: this
// is one without a screen. It keeps its work in its own store and never sends it, asks the Worker for a certificate as a
// phone does, signs its work, and writes the file with the code the app writes it with (packages/sync/src/backup*.ts),
// sealed for the local stack's own key (scripts/local-feature-keys.mjs).
import { createHash, generateKeyPairSync, randomUUID, sign as ed25519 } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { commands, derivePassage, newCommandId, type EventSpec, type LanguageState } from '@langquest-next/core';
import { newBackupId, newDataKey, parseBackupKeys, wrapForPassword, wrapForServer, type BackupHeader } from '@langquest-next/core/backup';
import { certRequestText, nearbyBytes } from '@langquest-next/core/nearby';
import { MemoryStore, SupabaseTransport, SyncClient } from '@langquest-next/sync';
import { backupContentsOf, planPieces, signUnsent, updateBackupFolder, writeBackupFile, type BackupFile, type BackupSeal } from '@langquest-next/sync/backup';
import { nodeBackupCrypto, TEST_SCRYPT } from '@langquest-next/sync/src/testing';
import { LOCAL_BACKUP_PUBLIC } from '../../scripts/local-feature-keys.mjs';
import { localServer, send, signIn } from './fixture';
import type { AccountKey, PassageKey, UiWorld } from './support';
import { wavOf } from './sync-helpers';

type LanguageKey = 'A' | 'B' | 'C';
type Signer = Parameters<typeof signUnsent>[2]['signerFor'] extends (orgId: string) => Promise<infer S> ? NonNullable<S> : never;

export type OrgFeature = 'nearby' | 'nearby_join' | 'backup';

/** Turn features on for an organization, as staff do with `npm run org-feature -- grant` (off for everyone by default). */
export async function grantFeatures(orgId: string, ...features: OrgFeature[]): Promise<void> {
  const s = localServer();
  const admin = createClient(s.url, s.service, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const feature of features) {
    const { data, error } = await admin.rpc('org_feature_grant', { p_org: orgId, p_feature: feature, p_by: 'UI tests' });
    if (error || data !== 'granted') throw new Error(`grant ${feature}: ${error?.message ?? String(data)}`);
  }
}

/** Turn one off again: a film needs Share nearby on while its phone signs its work, and off its screens after. */
export async function revokeFeature(orgId: string, feature: OrgFeature): Promise<void> {
  const s = localServer();
  const admin = createClient(s.url, s.service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.rpc('org_feature_revoke', { p_org: orgId, p_feature: feature, p_by: 'UI tests' });
  if (error) throw new Error(`revoke ${feature}: ${error.message}`);
}

/** This phone's key and its certificate from the Worker (`POST /api/nearby/certificate`), as nearbyIdentity.native.ts asks for them. */
async function signerOf(world: UiWorld, profileId: string, token: string, deviceId: string, language: string): Promise<(orgId: string) => Promise<Signer | null>> {
  const pair = generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey.export({ format: 'jwk' }).x!;
  const sign = async (message: Uint8Array) => ed25519(null, message, pair.privateKey).toString('base64url');
  const proof = await sign(nearbyBytes('certRequest', certRequestText({ profileId, deviceId, publicKey })));
  const res = await fetch(`${world.apiUrl}/api/nearby/certificate`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ publicKey, deviceId, languages: [language], proof })
  });
  if (res.status !== 200) throw new Error(`the Worker gave no certificate (${res.status}): is it running with the local stack's keys (scripts/web-dev-vars.ts)?`);
  const { chains } = (await res.json()) as { chains: { orgId: string; chain: unknown[] }[] };
  const held = new Map(chains.map((c) => [c.orgId, c.chain]));
  return async (orgId) => ({
    publicKey, sign, sha256: (bytes: Uint8Array) => new Uint8Array(createHash('sha256').update(bytes).digest()),
    chainFor: (actorId: string) => (actorId === profileId ? held.get(orgId) ?? null : null)
  }) as Signer;
}

export interface SavedBackup { name: string; mimeType: string; buffer: Buffer }

/** `who`'s phone, synced up to now, with nothing sent from here on. */
export async function offlinePhone(world: UiWorld, who: AccountKey, lang: LanguageKey = 'A') {
  const { sb, session } = await signIn(world, who);
  const { orgId, languageId } = world.languages[lang];
  const actorId = world.accounts[who].id;
  const deviceId = `ui-offline-${randomUUID()}`;
  const store = new MemoryStore();
  const newId = () => newCommandId(actorId, randomUUID());
  const client = new SyncClient<LanguageState>({ orgId, streamId: languageId, actorId, deviceId, store, transport: new SupabaseTransport(sb), newId } as never);
  await client.load();
  await send(client as SyncClient<unknown>, `${who}'s phone, before it went offline`);
  const signerFor = await signerOf(world, actorId, session.access_token, deviceId, `${orgId}/${languageId}`);
  const audio = new Map<string, Uint8Array>();
  const crypto = nodeBackupCrypto();

  const work = async (make: (s: LanguageState) => EventSpec[]) => { await client.appendMany(make(client.getState()) as never); };
  const seal = async (): Promise<BackupSeal> => {
    const id = newBackupId(crypto);
    const dataKey = newDataKey(crypto);
    const header: BackupHeader = {
      v: 1, id, orgIds: [orgId], part: 1, server: await wrapForServer(crypto, dataKey, parseBackupKeys(LOCAL_BACKUP_PUBLIC)[0]!, id),
      password: await wrapForPassword(crypto, dataKey, world.accounts[who].password ?? 'no password', id, TEST_SCRYPT)
    };
    return { crypto, dataKey, header, savedBy: actorId, savedAt: Date.now() };
  };
  /** What the phone would save now: its unsent work, signed first, and the recordings it names (backupPhone.native.ts `planFor`). */
  const planned = async (by: BackupSeal) => {
    const signed = await signUnsent(store, new Set([orgId]), { actorId, deviceId: async () => deviceId, signerFor });
    if (signed.signing !== 'ok') throw new Error(`the phone could not sign its work: ${signed.signing} ${signed.error ?? ''}`);
    const { pieces, files } = await backupContentsOf(store, new Set([orgId]), new Set(audio.keys()), (hash) => audio.get(hash)?.length ?? 0);
    const saved = files.filter((f) => audio.has(f.hash)).map((f): BackupFile => {
      const bytes = audio.get(f.hash)!;
      return { hash: f.hash, format: f.format ?? 'wav', orgId: f.orgId, streamId: f.streamId, size: bytes.length, read: async (at, length) => bytes.slice(at, at + length) };
    });
    return { plan: await planPieces(by, pieces, saved), changes: pieces.reduce((n, p) => n + p.rows.length, 0), recordings: saved.length };
  };

  return {
    /** How many changes and recordings a backup saved now holds. */
    holds: async () => { const { changes, recordings } = await planned(await seal()); return { changes, recordings }; },
    /** A note on the whole passage. */
    note: (key: PassageKey, words: string) => work((s) => commands(s).addNote({ commandId: newId(), unitId: world.passages[key].unitId, anchor: { kind: 'passage' }, text: words })),
    /** Record parts of these lengths and publish them as the passage's next version; its recordings' hashes. */
    publish: async (key: PassageKey, seconds: number[]): Promise<string[]> => {
      const unitId = world.passages[key].unitId;
      const hashes: string[] = [];
      for (const s of seconds) {
        const { bytes, ...card } = wavOf(s);
        audio.set(card.hash, bytes);
        hashes.push(card.hash);
        const recordingId = newId();
        await work((state) => commands(state).addRecording({ commandId: recordingId, recordingId, unitId, kind: 'target', card }));
      }
      await work((state) => commands(state).keepTake({ commandId: newId(), unitId, cardHashes: hashes, actorId }));
      await work((state) => commands(state).publishVersion({ commandId: newId(), unitId, cardHashes: hashes, actorId }));
      if (!derivePassage(client.getState(), unitId).latest) throw new Error(`${key} has no version on the phone`);
      return hashes;
    },
    /** "Save a backup": one file. */
    backup: async (name = 'langquest-backup-2026-12-23-0930.lqb'): Promise<SavedBackup> => {
      const by = await seal();
      const chunks: Uint8Array[] = [];
      const written = await writeBackupFile(by, (await planned(by)).plan, { openPart: async () => ({ write: async (b) => { chunks.push(b.slice()); }, close: async () => undefined }) });
      if (written.parts !== 1) throw new Error(`the backup came out in ${written.parts} parts`);
      return { name, mimeType: 'application/octet-stream', buffer: Buffer.concat(chunks) };
    },
    /** The folder a phone keeps a backup in, written under `dir`. */
    keptFolder: async (dir: string): Promise<string> => {
      mkdirSync(dir, { recursive: true });
      const by = await seal();
      const files = new Map<string, Uint8Array>();
      await updateBackupFolder(by, (await planned(by)).plan, {
        list: async () => new Map([...files].map(([n, b]) => [n, b.length])),
        read: async (n, at, length) => files.get(n)!.slice(at, at + length),
        create: async (n) => {
          const chunks: Uint8Array[] = [];
          return { write: async (b) => { chunks.push(b.slice()); }, close: async () => { files.set(n, new Uint8Array(Buffer.concat(chunks))); } };
        },
        remove: async (n) => { files.delete(n); }
      });
      for (const [n, b] of files) writeFileSync(path.join(dir, n), b);
      return dir;
    }
  };
}

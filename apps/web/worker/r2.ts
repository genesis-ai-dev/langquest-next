import { BadDigest, type BlobBucket, type BlobDeps } from './blobs';
import { serviceClient, type Env } from './env';
import { cachedBlobAccess, type Identity } from './isolateCache';

/** R2's code for bytes that do not match the checksum they were sent with. */
const BAD_DIGEST = /\(10037\)|did not match what we received/i;

/** The R2 binding as blobs.ts uses it. */
export function r2Bucket(r2: R2Bucket): BlobBucket {
  return {
    async get(key, range) {
      const object = await r2.get(key, range ? { range } : {});
      return object ? { size: object.size, body: object.body } : null;
    },
    async head(key) {
      const object = await r2.head(key);
      return object ? { size: object.size } : null;
    },
    async put(key, body, length, sha256, contentType) {
      // R2 needs to know a stream's length up front.
      const value = body instanceof Uint8Array ? body : body.pipeThrough(new FixedLengthStream(length));
      try {
        const object = await r2.put(key, value, { sha256, httpMetadata: { contentType } });
        if (!object) throw new Error('R2 stored nothing');
        return { size: object.size };
      } catch (e) {
        if (BAD_DIGEST.test(String((e as Error).message))) throw new BadDigest((e as Error).message);
        throw e;
      }
    },
    async delete(key) {
      await r2.delete(key);
    },
    async list(prefix, cursor) {
      const page = await r2.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
      return { objects: page.objects.map((o) => ({ key: o.key, size: o.size })), ...(page.truncated ? { cursor: page.cursor } : {}) };
    }
  };
}

/** `record_blob` with the service role: v1.BlobStored for an object now in R2 (an upload, a voice note, an import's file). */
export function blobRecorder(env: Env): BlobDeps['record'] {
  return async (orgId, streamId, hash, size) => {
    const { error } = await serviceClient(env).rpc('record_blob', { p_org: orgId, p_stream: streamId, p_hash: hash, p_size: size });
    if (error) throw new Error(`record_blob: ${error.message}`);
  };
}

/** This isolate's `blob_access` answers (isolateCache.ts), made at its first request: an isolate's secrets do not change. */
let mayUseCached: BlobDeps['mayUse'] | null = null;

/**
 * The file door's Worker wiring (index.ts): this bucket and the database with the service role. Here and
 * not in blobs.ts, which packages/sync's integration test type-checks without Cloudflare's types.
 */
export function blobDeps(
  env: Env,
  shared: { identityOf(token: string): Promise<Identity | null>; tally: NonNullable<BlobDeps['tally']> }
): Omit<BlobDeps, 'profileOf'> {
  return {
    bucket: r2Bucket(env.BLOBS),
    serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
    // Remembered per person, stream and mode for a minute (decisions.md 121).
    identityOf: shared.identityOf,
    // A Global Viewer reads only on aal2 (decisions.md 158), so the level goes with the question. Only
    // aal2 is sent: any other level answers as an unknown one does, and the call keeps working on a
    // database the Worker reaches before the migration that added p_aal.
    mayUse: mayUseCached ??= cachedBlobAccess(async (key, profileId, write, aal) => {
      const { data, error } = await serviceClient(env).rpc('blob_access', {
        p_name: key, p_profile: profileId, p_write: write, ...(aal === 'aal2' ? { p_aal: aal } : {})
      });
      if (error) throw new Error(`blob_access: ${error.message}`);
      return data === true;
    }),
    record: blobRecorder(env),
    // Asked every time, never through cachedBlobAccess, which remembers per person and stream: one file allowed
    // by naming an event would open the whole stream for a minute (docs/nearby-sync-plan.md section 6, Files).
    namedBy: async (key, profileId, eventId) => {
      const { data, error } = await serviceClient(env).rpc('blob_named_by', { p_name: key, p_profile: profileId, p_event: eventId });
      if (error) throw new Error(`blob_named_by: ${error.message}`);
      return data === true;
    },
    homeOf: async (key, profileId) => {
      const { data, error } = await serviceClient(env).rpc('library_file_home', { p_name: key, p_profile: profileId });
      if (error) throw new Error(`library_file_home: ${error.message}`);
      return typeof data === 'string' ? data : null;
    },
    tally: shared.tally
  };
}

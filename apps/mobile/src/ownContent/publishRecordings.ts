// Publishing a team's own recordings (docs/own-content.md, Recordings): each
// file becomes what phones play and goes to its language's files, then the
// passage's events say what it is. A passage is on the record only when all
// its files are on the server. All of it runs again safely: files and events
// are named by what they hold.
import { newCommandId, type LanguageState } from '@langquest-next/core';
import { recordingSpecs, type GivenFile, type PassagePlan, type StoredSound } from '@langquest-next/own-content';
import type { SyncClient } from '@langquest-next/sync';
import { uploadBlob } from '../server/blobTransport';
import { hashOf } from '../storage/storedFile';
import { getBlobStore } from '../sync/blobs';
import { phoneSound, SoundRefused } from './soundFiles';

export interface PublishRecordings {
  orgId: string;
  actorId: string;
  passages: readonly PassagePlan[];
  given: ReadonlyMap<string, GivenFile>;
  /** The language as the server has it now: the version a passage has is what the new ones come after. */
  clientFor: (languageId: string) => Promise<SyncClient<LanguageState>>;
  onProgress: (done: number) => void;
  /** The admin asked to stop: what is on the record stays, and no passage is begun. */
  stopped: () => boolean;
}
export interface PublishedRecordings { passages: number; refused: string[] }

/** Passages at once: each file is read, made and sent whole. */
const AT_ONCE = 2;
/** How often a passage's events are sent before publishing stops: each time sends up to 1,000. */
const TRIES = 5;

async function store(orgId: string, languageId: string, g: GivenFile): Promise<StoredSound> {
  const source = await hashOf(await g.read());
  const { bytes, durationMs } = await phoneSound(g);
  const files = await getBlobStore();
  const { hash } = await files.ingestBytes(bytes, 'm4a');
  const ref = { hash, format: 'm4a' as const };
  await uploadBlob(orgId, languageId, ref, files);
  // The server has it: a thousand recordings do not stay in the browser.
  files.remove([ref]);
  return { hash, format: 'm4a', durationMs, source };
}

export async function publishRecordings(c: PublishRecordings): Promise<PublishedRecordings> {
  const clients = new Map<string, Promise<SyncClient<LanguageState>>>();
  const client = (id: string) => { let x = clients.get(id); if (!x) clients.set(id, (x = c.clientFor(id))); return x; };
  const refused: string[] = [];
  let next = 0, passages = 0, done = 0, failed: { error: unknown } | null = null;
  const one = async (p: PassagePlan) => {
    const sounds = new Map<string, StoredSound>();
    const paths = [...new Set(p.versions.flatMap((v) => v.parts.map((x) => x.path)))];
    for (const path of paths) {
      try {
        sounds.set(path, await store(c.orgId, p.languageId, c.given.get(path)!));
      } catch (e) {
        if (!(e instanceof SoundRefused)) throw e;
        refused.push(path);
      }
      c.onProgress(++done);
    }
    // A passage without one of its parts would say it is whole.
    if (sounds.size < paths.length) return;
    const to = await client(p.languageId);
    const parent = to.passageLines().get(p.unitId).latest?.takeId ?? null;
    await to.appendMany(recordingSpecs(p, sounds, parent, (key) => newCommandId(c.actorId, `bring:${key}`)));
    // On the record only when the server has it all: the client is in memory alone, and keeps nothing for later. A computer
    // whose clock runs ahead is told the time, and sends again.
    for (let tries = 0; (await to.pendingCount()) > 0; tries++) {
      if (tries === TRIES) throw new Error('recordings not confirmed'); // i18n-ignore: for diagnostics
      const r = await to.push();
      if (r.rejected) throw new Error('recordings refused'); // i18n-ignore: for diagnostics
    }
    passages++;
  };
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (!failed && !c.stopped() && next < c.passages.length) {
      try { await one(c.passages[next++]!); } catch (error) { failed ??= { error }; }
    }
  }));
  if (failed) throw (failed as { error: unknown }).error;
  return { passages, refused };
}

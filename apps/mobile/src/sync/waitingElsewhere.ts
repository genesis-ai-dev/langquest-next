// What of this person's work waits on this device outside the open language: the organization's other languages for the
// sync icon and Sync (useWaitingElsewhere.ts), and every language of every organization for what may not go on while any
// waits, a browser's sign-out and deleting the account (account/useUnsentElsewhere.ts; decisions.md 12, 46).
import { languageName, languageRemoval, mayWriteFiles, ORG_STREAM, orgLanguages, orgName, privilegesFor, type OrgState } from '@langquest-next/core';
import { FILES_WAITING, filesWaitingKey, readWork, workWaitingKey, type EventStore, type WaitingWork } from '@langquest-next/sync';
import { workCount } from './uploadsModel';

/**
 * What waits in a language that is not open: `changes` of this person's in the log, and the files its session last
 * counted. Null when nothing does. Only the log and the files say whether anything waits; the session's own count says
 * how much, as people count it (waitingWork.ts).
 */
export async function waitingIn(store: Pick<EventStore, 'meta'>, orgId: string, languageId: string, changes: number): Promise<WaitingWork | null> {
  const files = Number(await store.meta(filesWaitingKey(orgId, languageId))) || 0;
  if (files === 0 && changes === 0) return null;
  const saved = readWork(await store.meta(workWaitingKey(orgId, languageId)));
  // Saved before this count was kept, or not yet: at least one passage, or one thing done, so "All uploaded" is never said over it.
  return saved && workCount(saved) > 0 ? saved : { passages: files > 0 ? 1 : 0, teammates: 0, other: files > 0 ? 0 : 1 };
}

/** Work of this person's in a stream that is not open: it goes up once they open it. */
export interface UnsentElsewhere {
  orgId: string;
  /** Null for the organization's own changes and recordings. */
  languageId: string | null;
  /** The language's name, or the organization's for its own changes. */
  name: string;
  work: WaitingWork;
  /** An admin removed the language: it opens only for a screen that names it. */
  removed: boolean;
}

/** `org/stream`, as the store's keys and `refused` below write it. */
export const streamKey = (orgId: string, streamId: string) => `${orgId}/${streamId}`;

/**
 * This person's unsent work outside the open language and the open organization's own stream, in every organization.
 * Left out is what they can no longer send, which holds nobody back (decisions.md 12): a language the organization does
 * not list or they have no role in, one the server `refused` when it was last open, and teammates' files held here.
 */
export async function unsentElsewhere(store: Pick<EventStore, 'meta' | 'metaUnder' | 'pendingStreamsBy' | 'pendingCountBy'>, at: {
  actorId: string; orgId: string; languageId: string | null; refused: ReadonlySet<string>;
  /** An organization's fold as this device has it. */
  orgState: (orgId: string) => Promise<OrgState | null>;
}): Promise<UnsentElsewhere[]> {
  const streams = new Map((await store.pendingStreamsBy(at.actorId)).map((s) => [streamKey(s.orgId, s.streamId), s]));
  for (const [key, files] of await store.metaUnder(FILES_WAITING)) {
    const cut = key.indexOf('/');
    if (Number(files) > 0) streams.set(key, { orgId: key.slice(0, cut), streamId: key.slice(cut + 1) });
  }
  const orgs = new Map<string, OrgState | null>();
  const out: UnsentElsewhere[] = [];
  for (const [key, { orgId, streamId }] of streams) {
    if (at.refused.has(key) || (orgId === at.orgId && (streamId === at.languageId || streamId === ORG_STREAM))) continue;
    if (!orgs.has(orgId)) orgs.set(orgId, await at.orgState(orgId));
    const org = orgs.get(orgId) ?? null;
    const changes = await store.pendingCountBy(orgId, streamId, at.actorId);
    if (streamId === ORG_STREAM) {
      // Its shared words' recordings wait too, where this person may send them: a change goes up before its file (LAN-779).
      const files = org?.org && !mayWriteFiles(org, at.actorId, ORG_STREAM) ? 0 : Number(await store.meta(filesWaitingKey(orgId, streamId))) || 0;
      const other = Math.max(changes, files);
      if (other > 0) out.push({ orgId, languageId: null, name: orgName(org) || orgId, work: { passages: 0, teammates: 0, other }, removed: false });
      continue;
    }
    // Only an organization this device has read can say so: until then the work holds.
    const listed = orgLanguages(org).some((l) => l.languageId === streamId);
    if (org?.org && (!listed || privilegesFor(org, at.actorId, streamId).size === 0)) continue;
    const work = await waitingIn(store, orgId, streamId, changes);
    if (!work || (changes === 0 && work.passages + work.other === 0)) continue;
    out.push({ orgId, languageId: streamId, name: languageName(org, streamId), work, removed: !!languageRemoval(org, streamId) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

import type { Hlc } from './hlc';
import type { Indexes } from './indexes';
import { derivePassage, type RequestView, type ReviewView, type Version } from './passage';
import { recordIndexes } from './passageIndexes';
import { repliesToOthers } from './passageNotes';
import type { LanguageState } from './state';

/** Updates for the Inbox (INBOX-1, CORE-7): what happened on a language's passages that concerns one person. Pure. */

type UpdateKind = 'request' | 'review' | 'revision' | 'kept' | 'request_done' | 'reply';

export interface Update {
  /** Stable, so read state kept on a device survives a refold. */
  id: string;
  kind: UpdateKind;
  unitId: string;
  by: string;
  hlc: Hlc;
  request?: RequestView;
  review?: ReviewView;
  version?: Version;
}

/**
 * An update that wants nothing more of the person: a request done or
 * withdrawn. The phone counts it as read and the server's Inbox drops it, so
 * finished work stops counting on the bell and in "New in ‹language›".
 */
export function settledUpdate(u: Pick<Update, 'kind' | 'request'>): boolean {
  return u.kind === 'request' && !!u.request && u.request.status !== 'open';
}

/**
 * What happened that concerns this person (INBOX-1, CORE-7): someone asked
 * them for something, reviewed a version they recorded, answered feedback
 * they gave, did what they asked, or replied to a note they wrote
 * (LAN-727). Never their own acts. Newest first.
 */
export function updatesFor(state: LanguageState, actorId: string, idx?: Indexes): Update[] {
  const ri = recordIndexes(state, idx);
  const keys = new Set<string>();
  for (const r of ri.requestsTo.get(actorId) ?? []) keys.add(r.unitId);
  for (const r of ri.requestsBy.get(actorId) ?? []) keys.add(r.unitId);
  for (const [unitId, takeIds] of ri.versions) {
    if (takeIds.some((t) => (state.submissions[t]?.actorId ?? state.takes[t]?.actorId) === actorId)) keys.add(unitId);
    else if (takeIds.some((t) => (ri.reviewsByTake.get(t) ?? []).some((r) => r.by === actorId))) keys.add(unitId);
  }
  for (const [unitId, notes] of ri.notes) if (repliesToOthers(notes).some((r) => r.to === actorId)) keys.add(unitId);
  const out: Update[] = [];
  for (const unitId of keys) {
    if (!state.units[unitId]) continue;
    const s = derivePassage(state, unitId, ri.idx);
    const base = { unitId };
    for (const r of s.requests) {
      if ((r.profileId === actorId || r.team?.memberIds.includes(actorId)) && r.by !== actorId) out.push({ ...base, id: `request:${r.id}`, kind: 'request', by: r.by, hlc: r.hlc, request: r });
      if (r.by === actorId && r.status === 'done') {
        const doneBy = r.what === 'record' ? s.versions.find((v) => v.hlc > r.hlc) : s.reviews.find((x) => x.requestId === r.id || (x.kindId === r.kindId && x.hlc > r.hlc));
        if (doneBy && doneBy.by !== actorId) out.push({ ...base, id: `done:${r.id}`, kind: 'request_done', by: doneBy.by, hlc: doneBy.hlc, request: r });
      }
    }
    for (const r of s.reviews) {
      const version = s.versions.find((v) => v.n === r.versionN);
      if (version?.by === actorId && r.by !== actorId) out.push({ ...base, id: `review:${r.id}`, kind: 'review', by: r.by, hlc: r.hlc, review: r, version });
      if (r.by === actorId && r.response && r.response.by !== actorId) {
        out.push({ ...base, id: `answer:${r.id}`, kind: r.response.decision === 'revised' ? 'revision' : 'kept', by: r.response.by, hlc: r.response.hlc, review: r });
      }
    }
    for (const { reply, to } of repliesToOthers(s.notes)) {
      if (to === actorId) out.push({ ...base, id: `reply:${reply.id}`, kind: 'reply', by: reply.by, hlc: reply.hlc });
    }
  }
  // The id settles equal clocks, so the order never rests on how the indexes were built.
  return out.sort((a, b) => (a.hlc < b.hlc ? 1 : a.hlc > b.hlc ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

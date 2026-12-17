import { changesSince, liveStateOf, sameFields, stateRevision, watchChanges, type Touched } from './changes';
import { teamMembers } from './checks';
import { indexesOf, type Indexes } from './indexes';
import type { PassageState } from './passage';
import { deriveFlow, deriveKinds, type LanguageFlow } from './passageFlow';
import type { Departure, KindDef, KindReview, PassageNote, PassageRequest, Undo } from './record';
import type { LanguageState } from './state';

/**
 * A language's record indexed for reading passages (`passage.ts`): takes,
 * reviews, requests and notes by passage and person, built once per state
 * and revision, and patched rather than rebuilt when a few events arrive.
 * The two caches below go together: one answers a state already read, the
 * other starts the next state's indexes from the last ones. Pure.
 */

/** A review or note its own author took back (decisions.md 111); anyone else's withdrawal counts for nothing. */
export function withdrawnBy<T extends { by: string }>(table: Record<string, Undo> | undefined, id: string, item: T): Undo | undefined {
  const w = table?.[id];
  return w && w.by === item.by ? w : undefined;
}

export interface RecordIndexes {
  idx: Indexes;
  kinds: KindDef[];
  flow: LanguageFlow;
  /** unitId -> submitted takes, oldest first */
  versions: Map<string, string[]>;
  /** unitId -> unsubmitted, unarchived takes, newest first */
  drafts: Map<string, string[]>;
  /** takeId -> takes of a passage that name it as their parent (a draft's line reads whether it was published) */
  children: Map<string, string[]>;
  /** takeId -> reviews of it, but those their authors took back */
  reviewsByTake: Map<string, KindReview[]>;
  /** takeId -> reviews of it their authors took back (decisions.md 111) */
  withdrawnByTake: Map<string, (KindReview & { withdrawn: Undo })[]>;
  departures: Map<string, Departure[]>;
  requests: Map<string, PassageRequest[]>;
  requestsTo: Map<string, PassageRequest[]>;
  requestsBy: Map<string, PassageRequest[]>;
  notes: Map<string, PassageNote[]>;
  /** takeId -> change note from NoteAdded(anchor version, role change) */
  changeNotes: Map<string, PassageNote>;
  /** unitId -> derived state, filled lazily */
  passages: Map<string, PassageState>;
}

/**
 * One set of indexes per state object and revision. The app publishes a
 * fresh top-level copy per change (`publishedCopy`); a client's live state
 * is mutated in place and bumps its revision with every applied event.
 */
const cache = new WeakMap<LanguageState, { revision: number; ri: RecordIndexes }>();

/**
 * Per live state, the latest indexes built for it or for a copy of it: the
 * live revision they were built at and the state they were built for. The
 * next state's indexes start from them and redo only what the events since
 * touched (`changesSince`), so one new take re-derives one passage, not
 * the language (performance-audit-app.md C1). Only the latest is kept.
 */
const latest = new WeakMap<LanguageState, { ri: RecordIndexes; revision: number; source: LanguageState }>();

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/** Clock order, then id, so equal clocks never leave the order to arrival. */
export const byHlc = <T extends { hlc: string; id?: string }>(a: T, b: T) =>
  a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : (a.id ?? '') < (b.id ?? '') ? -1 : (a.id ?? '') > (b.id ?? '') ? 1 : 0;

/** Versions: by when they were submitted, then take id. */
const versionOrder = (state: LanguageState) => {
  const at = (id: string) => state.submissions[id]?.hlc ?? '';
  return (a: string, b: string) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : a < b ? -1 : 1);
};

/** Drafts: newest first, then the higher take id. */
const draftOrder = (state: LanguageState) => (a: string, b: string) => {
  const ha = state.takes[a]!.hlc;
  const hb = state.takes[b]!.hlc;
  return ha < hb ? 1 : ha > hb ? -1 : a < b ? 1 : -1;
};

const isDraft = (state: LanguageState, id: string): boolean => {
  const t = state.takes[id]!;
  return !state.submissions[id] && !t.archived && t.cardHashes.length > 0;
};

/** Everyone a request is open to: its person, and its team but the asker (ADR-029). */
function requestRecipients(state: LanguageState, r: PassageRequest): string[] {
  const out = r.profileId ? [r.profileId] : [];
  if (r.teamId) for (const id of teamMembers(state, r.teamId)) if (id !== r.by) out.push(id);
  return out;
}

export function recordIndexes(state: LanguageState, idx?: Indexes): RecordIndexes {
  const revision = stateRevision(state);
  const hit = cache.get(state);
  if (hit && hit.revision === revision) return hit.ri;
  const live = liveStateOf(state);
  const now = stateRevision(live);
  const prev = latest.get(live);
  const changes = prev && sameFields(prev.source, state) ? changesSince(live, prev.revision) : null;
  const ri = prev && changes && !changes.includes('all')
    ? patchIndexes(state, prev.ri, changes as readonly Touched[], idx)
    : buildRecordIndexes(state, idx ?? indexesOf(state));
  latest.set(live, { ri, revision: now, source: state });
  watchChanges(live, 'passages', now);
  cache.set(state, { revision, ri });
  return ri;
}

function buildRecordIndexes(state: LanguageState, idx: Indexes): RecordIndexes {
  const reviewsByTake = new Map<string, KindReview[]>();
  const withdrawnByTake = new Map<string, (KindReview & { withdrawn: Undo })[]>();
  for (const r of Object.values(state.kindReviews)) {
    const withdrawn = withdrawnBy(state.withdrawnReviews, r.id, r);
    if (withdrawn) push(withdrawnByTake, r.takeId, { ...r, withdrawn });
    else push(reviewsByTake, r.takeId, r);
  }
  const versions = new Map<string, string[]>();
  const drafts = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const takes = Object.keys(state.takes).filter((id) => state.takes[id]!.unitId);
  for (const id of takes.filter((id) => state.submissions[id]).sort(versionOrder(state))) push(versions, state.takes[id]!.unitId, id);
  for (const id of takes.filter((id) => isDraft(state, id)).sort(draftOrder(state))) push(drafts, state.takes[id]!.unitId, id);
  for (const id of takes) {
    const parent = state.takes[id]!.parentTakeId;
    if (parent) push(children, parent, id);
  }
  const departures = new Map<string, Departure[]>();
  for (const d of Object.values(state.departures).sort(byHlc)) push(departures, d.unitId, d);
  const requests = new Map<string, PassageRequest[]>();
  const requestsTo = new Map<string, PassageRequest[]>();
  const requestsBy = new Map<string, PassageRequest[]>();
  for (const r of Object.values(state.requests).sort(byHlc)) {
    push(requests, r.unitId, r);
    for (const id of requestRecipients(state, r)) push(requestsTo, id, r);
    push(requestsBy, r.by, r);
  }
  const notes = new Map<string, PassageNote[]>();
  const changeNotes = new Map<string, PassageNote>();
  for (const n of Object.values(state.notes).sort(byHlc)) {
    if (withdrawnBy(state.withdrawnNotes, n.id, n)) continue;
    if (n.anchor.kind === 'version' && n.anchor.role === 'change') {
      if (!changeNotes.has(n.anchor.takeId)) changeNotes.set(n.anchor.takeId, n);
      continue;
    }
    push(notes, n.unitId, n);
  }
  return {
    idx, kinds: deriveKinds(state), flow: deriveFlow(state), versions, drafts, children, reviewsByTake, withdrawnByTake,
    departures, requests, requestsTo, requestsBy, notes, changeNotes, passages: new Map()
  };
}

/** Replace a map's list with `f` of it; an empty list leaves the map, since a full build never holds one. */
function edit<V>(m: Map<string, V[]>, key: string, f: (list: readonly V[]) => V[]): void {
  const next = f(m.get(key) ?? []);
  if (next.length) m.set(key, next);
  else m.delete(key);
}

/** A copy of `list` with `item` where a full build's sort puts it (each order here is total, so the place is unique). */
function insertSorted<V>(list: readonly V[], item: V, order: (a: V, b: V) => number): V[] {
  let i = 0;
  while (i < list.length && order(list[i]!, item) <= 0) i++;
  return [...list.slice(0, i), item, ...list.slice(i)];
}

const withoutId = <V extends { id: string }>(list: readonly V[], id: string): V[] => list.filter((x) => x.id !== id);

/**
 * The indexes a full build would give for `state`, made from `prev` and
 * what every event since touched (none of them 'all'): touched entries are
 * moved or added, touched passages are derived again, the rest are kept.
 * Never mutates `prev`, which other states may still be using.
 */
function patchIndexes(state: LanguageState, prev: RecordIndexes, changes: readonly Touched[], idx?: Indexes): RecordIndexes {
  const units = new Set<string>();
  const takes = new Set<string>();
  const reviews = new Set<string>();
  const departures = new Set<string>();
  const requests = new Set<string>();
  const notes = new Set<string>();
  for (const c of changes) {
    for (const id of c.units) units.add(id);
    for (const id of c.takes) takes.add(id);
    for (const id of c.reviews) reviews.add(id);
    for (const id of c.departures) departures.add(id);
    for (const id of c.requests) requests.add(id);
    for (const id of c.notes) notes.add(id);
  }
  const nothing = !units.size && !takes.size && !reviews.size && !departures.size && !requests.size && !notes.size;
  if (nothing && (idx ?? prev.idx) === prev.idx) return prev;
  // The maps are shared with `prev` until one is written: a copy of each map an event edits, not of all twelve.
  const ri: RecordIndexes = { ...prev, idx: idx ?? prev.idx };
  const copied = new Set<keyof RecordIndexes>();
  const own = <K extends keyof RecordIndexes>(key: K): RecordIndexes[K] => {
    if (!copied.has(key)) {
      copied.add(key);
      ri[key] = new Map(prev[key] as Map<unknown, unknown>) as RecordIndexes[K];
    }
    return ri[key];
  };
  for (const id of reviews) {
    const r = state.kindReviews[id];
    if (!r) continue;
    // A take-back can arrive before the review it names (decisions.md 111): the review then goes with the withdrawn ones.
    const withdrawn = withdrawnBy(state.withdrawnReviews, id, r);
    edit(own('reviewsByTake'), r.takeId, (l) => (withdrawn ? withoutId(l, id) : [...withoutId(l, id), r]));
    edit(own('withdrawnByTake'), r.takeId, (l) => (withdrawn ? [...withoutId(l, id), { ...r, withdrawn }] : withoutId(l, id)));
    takes.add(r.takeId);
  }
  for (const id of departures) {
    const d = state.departures[id];
    if (!d) continue;
    edit(own('departures'), d.unitId, (l) => insertSorted(withoutId(l, id), d, byHlc));
    units.add(d.unitId);
  }
  for (const id of requests) {
    const r = state.requests[id];
    if (!r) continue;
    edit(own('requests'), r.unitId, (l) => insertSorted(withoutId(l, id), r, byHlc));
    edit(own('requestsBy'), r.by, (l) => insertSorted(withoutId(l, id), r, byHlc));
    const to = requestRecipients(state, r);
    const requestsTo = own('requestsTo');
    for (const p of new Set(to)) edit(requestsTo, p, (l) => withoutId(l, id));
    for (const p of to) edit(requestsTo, p, (l) => insertSorted(l, r, byHlc));
    units.add(r.unitId);
  }
  for (const id of notes) {
    const n = state.notes[id];
    if (!n) continue;
    // A note whose take-back came first is left out, as a full build leaves it.
    if (withdrawnBy(state.withdrawnNotes, id, n)) {
      if (n.anchor.kind !== 'version' || n.anchor.role !== 'change') edit(own('notes'), n.unitId, (l) => withoutId(l, id));
      units.add(n.unitId);
      continue;
    }
    if (n.anchor.kind === 'version' && n.anchor.role === 'change') {
      const had = ri.changeNotes.get(n.anchor.takeId);
      if (!had || had.id === id || byHlc(n, had) < 0) own('changeNotes').set(n.anchor.takeId, n);
      takes.add(n.anchor.takeId);
    } else {
      edit(own('notes'), n.unitId, (l) => insertSorted(withoutId(l, id), n, byHlc));
    }
    units.add(n.unitId);
  }
  for (const id of takes) {
    // A draft whose line reaches this take reads whether it was published,
    // even before the take itself arrives.
    for (const c of ri.children.get(id) ?? []) units.add(state.takes[c]!.unitId);
    const t = state.takes[id];
    if (!t?.unitId) continue;
    units.add(t.unitId);
    if (t.parentTakeId) edit(own('children'), t.parentTakeId, (l) => (l.includes(id) ? [...l] : [...l, id]));
    edit(own('versions'), t.unitId, (l) => l.filter((x) => x !== id));
    edit(own('drafts'), t.unitId, (l) => l.filter((x) => x !== id));
    if (state.submissions[id]) edit(own('versions'), t.unitId, (l) => insertSorted(l, id, versionOrder(state)));
    else if (isDraft(state, id)) edit(own('drafts'), t.unitId, (l) => insertSorted(l, id, draftOrder(state)));
  }
  if (units.size) {
    const passages = own('passages');
    for (const u of units) passages.delete(u);
  }
  return ri;
}

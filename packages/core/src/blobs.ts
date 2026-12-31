import { fileChangesSince, liveStateOf, watchChanges, type FileMap, type FileTouch } from './changes';
import type { EventPayloads, EventType } from './events';
import { unitAncestry } from './materials';
import { unitsAskedOf } from './passageLines';
import { stateRevision } from './reducer';
import type { CardCleanUp, LanguageState, Register } from './state';

/**
 * Blob work lists, derived on every pass (PLAN.md section 14 rule 1).
 * There is no queue: a card referenced by the fold that the server has not
 * confirmed and that exists on this device IS the upload list.
 */

export interface BlobRef {
  hash: string;
  format: 'wav' | 'm4a';
  /** The unit this blob belongs to; download scope is a set of units. */
  unitId: string;
  /**
   * A part's cleaned sound: the part as recorded, which stays on the server
   * and which no phone downloads while the note names this file, unless a
   * version or draft not deleted still plays it (decisions.md 176, amended
   * 2026-11-23: `FilePlan.aside`).
   */
  replaces?: string;
  /**
   * For an upload by someone who only views: the accepted event that names this file, which
   * lets them put a teammate's recording up (docs/nearby-sync-plan.md section 6, `x-named-by`).
   */
  namedBy?: string;
}

/** Where each event that can name a voice note keeps its hash. */
const VOICE_NOTE_FIELD: Partial<Record<EventType, string>> = {
  'v1.ReviewRecorded': 'commentBlobHash',
  'v1.RequestMade': 'noteBlobHash',
  'v2.RequestMade': 'noteBlobHash',
  'v1.DepartureRecorded': 'reasonBlobHash',
  'v1.NoteAdded': 'blobHash',
  'v1.ResponseRecorded': 'blobHash',
  'v1.KeyTermAudioRenderingAdded': 'blobHash',
  'v1.KeyTermAdjusted': 'blobHash',
  'v1.MaterialFieldSet': 'blobHash',
  'v1.KeyTermLinkNoted': 'blobHash',
  'v1.KeyTermRowNoted': 'blobHash',
  'v1.UnitTitleRecordingSet': 'blobHash'
};

/**
 * The voice note an event names: audio whose event has no format field
 * (decisions.md 30), so it is m4a unless `v1.AudioFormatSet` says
 * otherwise (decisions.md 77). Every field `referencedBlobs` reads as a
 * voice note is here, so the app can say a note's format with the event
 * that names it.
 */
export function voiceNoteOf(event: { type: EventType; payload: unknown }): string | undefined {
  const field = VOICE_NOTE_FIELD[event.type];
  const hash = field ? (event.payload as Record<string, unknown>)[field] : undefined;
  return typeof hash === 'string' && hash !== '' ? hash : undefined;
}

/**
 * The `v1.AudioFormatSet` events a batch needs: one for each voice note it
 * names whose file here is not m4a and whose format the log does not
 * already say. `formatHere` is the local store's answer for a hash.
 */
export function audioFormatsFor(
  state: LanguageState | null,
  items: readonly { type: EventType; payload: unknown }[],
  formatHere: (hash: string) => string | undefined
): { type: 'v1.AudioFormatSet'; payload: EventPayloads['v1.AudioFormatSet'] }[] {
  const out = new Map<string, 'wav'>();
  for (const item of items) {
    const hash = voiceNoteOf(item);
    if (hash && formatHere(hash) === 'wav' && state?.audioFormats[hash]?.value !== 'wav') out.set(hash, 'wav');
  }
  return [...out].map(([hash, format]) => ({ type: 'v1.AudioFormatSet', payload: { hash, format } }));
}

type Verdict = LanguageState['blobs'][string];

/**
 * What the language's audio is, read once per state and revision: every
 * file it references, the order the log names them in, where each
 * passage's audio lives, and the server's verdict on each. The upload and
 * download workers, the space reclaimer and the offline screens all ask
 * after every change and every file that arrives; each used to walk the
 * whole language for itself: 0.1 to 0.25 s of a Mac's time per change for
 * Koro Miyan's 61,000 files, and as much again for every audio file that
 * came down. Keyed like the passage indexes (`recordIndexes`): the fold
 * bumps a state's revision with every event it applies, so a hit is never
 * stale.
 *
 * The plan of a language held whole in memory is kept between changes
 * and patched from the change log (`KeptFiles`): a new recording, note or
 * review appends its files where a full build would place them, so a work
 * list after a change no longer walks the whole language
 * (docs/decisions/2026-12-16-the-file-plan-is-patched-from-the-change-log.md).
 *
 * A phone that keeps a language on disk (decisions.md 143) makes its own
 * plan (`filePlan`) from the files memory names and those its table lists
 * for the passages or files a question is about, so planning never needs
 * the records themselves.
 */
export interface FilePlan {
  refs: ReadonlyMap<string, BlobRef>;
  /** Each referenced file's place in `refs`, so a list made from a few files keeps the log's order. */
  order: ReadonlyMap<string, number>;
  /**
   * Parts as recorded whose cleaned sound plays instead, and that no version
   * or draft not deleted still plays: uploaded like any part, never
   * downloaded (decisions.md 176). One that a version still plays (it was
   * handed on before the clean-up) is not aside: it comes with its passage
   * and counts for it, since a review or back translation of that version
   * plays it, offline too (amended 2026-11-23; LAN-317).
   */
  aside: ReadonlySet<string>;
  idx: AudioIndex;
  /** The server's latest verdict on a file. */
  verdict(hash: string): Verdict | undefined;
  units: LanguageState['units'];
  unitPlaces: LanguageState['unitPlaces'] | undefined;
  /** Per offline scope asked about with this plan: the files its passages need, and those the server has, in order. */
  scoped: Map<string, Scoped>;
  /** The same answers by the scope's own identity: a caller that asks again with the same Set skips the sort and join. */
  byScope: WeakMap<ReadonlySet<string>, Scoped>;
}

/** What one offline scope needs (`forScope`), with its passages, so a kept plan can patch it. */
interface Scoped {
  needed: Set<string>;
  stored: BlobRef[];
  units: ReadonlySet<string>;
  /** Dropped from `scoped`, so no longer patched: worked out again if its Set is asked about. */
  stale?: true;
}

const plans = new WeakMap<LanguageState, { revision: number; plan: FilePlan }>();

/** The plan of a language held whole in memory. */
export function filePlanOf(state: LanguageState): FilePlan {
  return planOf(state);
}

function planOf(state: LanguageState): FilePlan {
  const k = keptOf(state);
  if (k) return (k.files ??= keptFiles(state)).plan;
  // A published copy, or a state no event was folded into: planned once.
  const revision = stateRevision(state);
  const hit = plans.get(state);
  if (hit && hit.revision === revision) return hit.plan;
  const refs = collectRefs(state);
  const plan = filePlan(state, refs, (hash) => state.blobs[hash], playedParts(Object.values(state.takes), replacedParts(refs)));
  plans.set(state, { revision, plan });
  return plan;
}

/**
 * A plan from files listed some other way: those a language kept on disk
 * names for the passages or files in question, beside what memory names.
 * `state` gives the materials and key terms passages inherit audio from,
 * and the units they sit in.
 */
export function filePlan(
  state: Pick<LanguageState, 'materials' | 'keyTerms' | 'units' | 'unitPlaces' | 'unitTitleRecordings' | 'sharedLinks'>,
  refs: ReadonlyMap<string, BlobRef>,
  verdict: (hash: string) => Verdict | undefined,
  played: ReadonlySet<string> = new Set()
): FilePlan {
  const order = new Map<string, number>();
  let n = 0;
  for (const hash of refs.keys()) order.set(hash, n++);
  return planWith(state, refs, order, verdict, played);
}

function planWith(
  state: Pick<LanguageState, 'materials' | 'keyTerms' | 'units' | 'unitPlaces' | 'unitTitleRecordings' | 'sharedLinks'>,
  refs: ReadonlyMap<string, BlobRef>,
  order: ReadonlyMap<string, number>,
  verdict: (hash: string) => Verdict | undefined,
  played: ReadonlySet<string>
): FilePlan {
  const aside = new Set<string>();
  // A part as recorded that a version or draft still plays is not set aside (`playedParts`).
  for (const ref of refs.values()) if (ref.replaces && !played.has(ref.replaces)) aside.add(ref.replaces);
  return { refs, order, aside, idx: audioIndex(state, refs, aside), verdict, units: state.units, unitPlaces: state.unitPlaces, scoped: new Map(), byScope: new WeakMap() };
}

/**
 * Every part a version or draft not deleted plays. A part as recorded that
 * one of them plays is not set aside when Clean up puts its cleaned sound in
 * a new draft (decisions.md 176, amended 2026-11-23): a version handed on
 * before the clean-up keeps playing it, and a review or back translation of
 * that version plays it on a phone offline too (LAN-317). A draft the
 * clean-up retired is deleted, so a part cleaned before it was handed on
 * stays off phones as before.
 */
export function playedParts(takes: Iterable<Pick<LanguageState['takes'][string], 'cardHashes' | 'archived'>>, among?: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  // Only the parts a cleaned sound replaces are asked about: a language with none walks no take.
  if (among && among.size === 0) return out;
  for (const t of takes) if (!t.archived) for (const hash of t.cardHashes) if (!among || among.has(hash)) out.add(hash);
  return out;
}

/** The parts as recorded that a cleaned sound among these files plays instead of (decisions.md 176). */
export function replacedParts(refs: ReadonlyMap<string, BlobRef>): Set<string> {
  const out = new Set<string>();
  for (const ref of refs.values()) if (ref.replaces) out.add(ref.replaces);
  return out;
}

/** Every blob the language references: recording cards and reference audio. Read-only: a live language's grows with it (`KeptFiles`). */
export function referencedBlobs(state: LanguageState): ReadonlyMap<string, BlobRef> {
  return planOf(state).refs;
}

/**
 * What a scope needs, worked out once per plan, and patched with a kept plan
 * (`KeptFiles`): the workers and the reclaimer ask with the same scope after
 * every file and every change. Read-only: a live language's changes with it.
 */
export function forScope(plan: FilePlan, scope: ReadonlySet<string>): { needed: ReadonlySet<string>; stored: readonly BlobRef[] } {
  // A scope Set is not changed once it has been passed in here (`defaultOfflineScope` keeps one while it holds).
  const same = plan.byScope.get(scope);
  if (same && !same.stale) return same;
  const key = [...scope].sort().join('\n');
  let hit = plan.scoped.get(key);
  if (!hit) {
    const needed = scopedHashes(plan, scope);
    hit = { needed, stored: inOrder(plan, needed, (ref) => plan.verdict(ref.hash)?.stored === true), units: new Set(scope) };
    // A person has one scope at a time; a few cover the screens that ask about others.
    if (plan.scoped.size >= 4) {
      const [first, dropped] = plan.scoped.entries().next().value!;
      dropped.stale = true;
      plan.scoped.delete(first);
    }
    plan.scoped.set(key, hit);
  }
  plan.byScope.set(scope, hit);
  return hit;
}

/** Refs for some files, in the order the language names them. */
function inOrder(plan: FilePlan, hashes: Iterable<string>, keep: (ref: BlobRef) => boolean): BlobRef[] {
  const out: BlobRef[] = [];
  for (const hash of hashes) {
    const ref = plan.refs.get(hash);
    if (ref && keep(ref)) out.push(ref);
  }
  return out.sort((a, b) => plan.order.get(a.hash)! - plan.order.get(b.hash)!);
}

/**
 * The cleaned files Clean up's notes on one passage's parts name
 * (decisions.md 176), each with its part as recorded (`from`), and
 * `replaces` when the note says the cleaned file plays instead of it. A
 * note that no longer says so still names the file, so a kept language's
 * audio row for it is written again without `replaces`.
 */
export function cleanedFiles(notes: Readonly<Record<string, Register<CardCleanUp>>>): { hash: string; format: BlobRef['format']; from: string; replaces?: string }[] {
  const out: { hash: string; format: BlobRef['format']; from: string; replaces?: string }[] = [];
  for (const [from, note] of Object.entries(notes)) {
    for (const [hash, format] of Object.entries(note.value.files)) {
      out.push(note.value.use === 'cleaned' && note.value.cleanedHash === hash ? { hash, format, from, replaces: from } : { hash, format, from });
    }
  }
  return out;
}

/** A voice note's format, as its recording device said (decisions.md 77): m4a unless the log says otherwise. */
export function voiceFormat(state: Pick<LanguageState, 'audioFormats'>, hash: string): BlobRef['format'] {
  return state.audioFormats[hash]?.value ?? 'm4a';
}

/** The record's own audio (decision 30) one entry names, with its format when the entry says it; a voice note's comes from the log. */
export function recordAudio(map: string, value: unknown): { hash: string; format?: BlobRef['format']; replaces?: string }[] {
  const out: { hash: string; format?: BlobRef['format']; replaces?: string }[] = [];
  const add = (hash: string | undefined, format?: BlobRef['format']) => { if (hash) out.push(format ? { hash, format } : { hash }); };
  switch (map) {
    case 'cardCleanUps':
      for (const { from: _, ...c } of cleanedFiles(value as LanguageState['cardCleanUps'][string])) out.push(c);
      break;
    case 'recordings': for (const c of (value as LanguageState['recordings'][string]).cards) add(c.hash, c.format ?? 'wav'); break;
    case 'responses': add((value as LanguageState['responses'][string]).blobHash); break;
    case 'notes': add((value as LanguageState['notes'][string]).blobHash); break;
    case 'departures': add((value as LanguageState['departures'][string]).reasonBlobHash); break;
    case 'requests': add((value as LanguageState['requests'][string]).noteBlobHash); break;
    case 'kindReviews': {
      const r = value as LanguageState['kindReviews'][string];
      add(r.commentBlobHash);
      for (const c of r.artifacts ?? []) add(c.hash, c.format ?? 'wav');
      break;
    }
  }
  return out;
}

/**
 * The kinds of record that name files, in the order a full build walks
 * them: a file two records name belongs to the first, and a list of files
 * keeps this order (`FilePlan.order`).
 */
const RECORDINGS = 0;
const CLEANUPS = 1;
const MATERIALS = 2;
const ADJUSTMENTS = 3;
const RENDERINGS = 4;
const LINK_NOTES = 5;
const ROW_NOTES = 6;
const TITLES = 7;
const RESPONSES = 8;
const NOTES = 9;
const DEPARTURES = 10;
const REQUESTS = 11;
const REVIEWS = 12;
const KINDS = 13;

/**
 * One file a record names: its kind, hash and passage, its format (null: a
 * voice note's, read from the log when it is placed), the take its passage
 * was read from, and the part as recorded a cleaned sound plays instead of.
 */
type Emit = (kind: number, hash: string, unitId: string, format: BlobRef['format'] | null, take?: string, replaces?: string) => void;

const takeUnit = (state: LanguageState, takeId: string): string => state.takes[takeId]?.unitId ?? '';

/** The files one record of these maps names, as a full build reads them. */
function recordFiles(state: LanguageState, map: FileMap, id: string, emit: Emit): void {
  switch (map) {
    case 'recordings': {
      const r = state.recordings[id];
      if (r) for (const c of r.cards) emit(RECORDINGS, c.hash, r.unitId, c.format ?? 'wav');
      break;
    }
    case 'responses': {
      const r = state.responses[id];
      if (r?.blobHash) emit(RESPONSES, r.blobHash, takeUnit(state, id), null, id);
      break;
    }
    // The record's own audio (decision 30): voice notes, spoken feedback and
    // reasons, directions, and what a producing kind made. Named only by the
    // event that uses it; voice notes are m4a unless the log says otherwise
    // (77), artifacts carry their format.
    case 'notes': {
      const n = state.notes[id];
      if (n?.blobHash) emit(NOTES, n.blobHash, n.unitId, null);
      break;
    }
    case 'departures': {
      const d = state.departures[id];
      if (d?.reasonBlobHash) emit(DEPARTURES, d.reasonBlobHash, d.unitId, null);
      break;
    }
    case 'requests': {
      const r = state.requests[id];
      if (r?.noteBlobHash) emit(REQUESTS, r.noteBlobHash, r.unitId, null);
      break;
    }
    case 'kindReviews': {
      const r = state.kindReviews[id];
      if (!r) break;
      const unitId = takeUnit(state, r.takeId);
      if (r.commentBlobHash) emit(REVIEWS, r.commentBlobHash, unitId, null, r.takeId);
      for (const c of r.artifacts ?? []) if (c.hash) emit(REVIEWS, c.hash, unitId, c.format ?? 'wav', r.takeId);
      break;
    }
  }
}

/** Every file the language names, kind by kind, record by record, in the order a full build places them. */
function walkFiles(state: LanguageState, emit: Emit): void {
  for (const id of Object.keys(state.recordings)) recordFiles(state, 'recordings', id, emit);
  // A part's cleaned sound, named by Clean up's note (decisions.md 176); `recordAudio` says the same for a kept language.
  for (const [unitId, notes] of Object.entries(state.cardCleanUps ?? {})) {
    for (const c of cleanedFiles(notes)) emit(CLEANUPS, c.hash, unitId, c.format, undefined, c.replaces);
  }
  for (const m of Object.values(state.materials)) {
    const unitId = m.scope.unitId ?? '';
    for (const f of Object.values(m.fields)) if (f.value.blobHash) emit(MATERIALS, f.value.blobHash, unitId, null);
  }
  for (const t of Object.values(state.keyTerms)) {
    for (const a of Object.values(t.adjustments)) {
      if (a.blobHash) emit(ADJUSTMENTS, a.blobHash, a.duringTakeId ? takeUnit(state, a.duringTakeId) : '', null, a.duringTakeId || undefined);
    }
  }
  for (const t of Object.values(state.keyTerms)) {
    for (const a of Object.values(t.audioRenderings ?? {})) emit(RENDERINGS, a.blobHash, a.duringTakeId ? takeUnit(state, a.duringTakeId) : '', null, a.duringTakeId || undefined);
  }
  // A voice note on a link from a word to a shared word (sharedKeyTerms.ts) belongs to no passage.
  for (const n of Object.values(state.sharedLinks?.notes ?? {})) if (n.blobHash) emit(LINK_NOTES, n.blobHash, '', null);
  // So does a voice note on a row (docs/decisions/2026-12-07-key-words-in-rows.md).
  for (const n of Object.values(state.sharedLinks?.rowNotes ?? {})) if (n.blobHash) emit(ROW_NOTES, n.blobHash, '', null);
  // A title said aloud shows on the map, whichever passages a phone keeps.
  for (const r of Object.values(state.unitTitleRecordings ?? {})) if (r.value.blobHash) emit(TITLES, r.value.blobHash, '', null);
  for (const id of Object.keys(state.responses)) recordFiles(state, 'responses', id, emit);
  for (const id of Object.keys(state.notes)) recordFiles(state, 'notes', id, emit);
  for (const id of Object.keys(state.departures)) recordFiles(state, 'departures', id, emit);
  for (const id of Object.keys(state.requests)) recordFiles(state, 'requests', id, emit);
  for (const id of Object.keys(state.kindReviews)) recordFiles(state, 'kindReviews', id, emit);
}

/**
 * The files something in the record still uses: a version or draft, a deleted one too, plays the part, or a
 * note, review, key word or other record names it. A part no version or draft holds is not here by itself,
 * though its recording names it: taking a version out of the record (`v1.Redacted`) leaves that event.
 */
export function filesInUse(state: LanguageState): Set<string> {
  const out = new Set<string>();
  for (const t of Object.values(state.takes)) for (const hash of t.cardHashes) out.add(hash);
  walkFiles(state, (kind, hash) => { if (kind !== RECORDINGS && kind !== CLEANUPS) out.add(hash); });
  return out;
}

function refOf(state: LanguageState, hash: string, unitId: string, format: BlobRef['format'] | null, replaces?: string): BlobRef {
  const f = format ?? voiceFormat(state, hash);
  return replaces !== undefined ? { hash, format: f, replaces, unitId } : { hash, format: f, unitId };
}

function collectRefs(state: LanguageState): Map<string, BlobRef> {
  const out = new Map<string, BlobRef>();
  walkFiles(state, (_kind, hash, unitId, format, _take, replaces) => {
    if (!out.has(hash)) out.set(hash, refOf(state, hash, unitId, format, replaces));
  });
  return out;
}

// ---- the plan of a live state, kept between changes ------------------------

/** Room for each kind's files in `FilePlan.order`: a kind's numbers come after the kind before. */
const SPAN = 2 ** 32;

/**
 * A live state's files by kind, each kind in the order its records were
 * added, which is the order a full build walks them: the plan's `refs` and
 * `order` read through these, so a file appended to its kind is where a
 * full build would place it.
 */
interface KeptFiles {
  plan: FilePlan;
  kinds: Map<string, BlobRef>[];
  kindOf: Map<string, number>;
  orderOf: Map<string, number>;
  next: number[];
  /** Files whose format is the log's (`voiceFormat`), set again when an `AudioFormatSet` arrives. */
  voiced: Set<string>;
  /** Takes a file's passage was read from that the state held as a placeholder or not at all: their compose moves the file. */
  pending: Set<string>;
  /** Parts as recorded that a cleaned sound among these files plays instead of (`replacedParts`). */
  replaced: Set<string>;
}

/** A live state's kept plan and default scopes, as of a revision. */
interface Kept {
  revision: number;
  /** Built at the first ask for the plan, and dropped after a change it cannot be patched for. */
  files: KeptFiles | null;
  scopes: Map<string, KeptScope>;
}

interface KeptScope {
  /** Passages the person recorded or composed in (`workedBy`); null after a change that may have taken one away. */
  worked: Set<string> | null;
  /** The last answer, the revision it was given at, and the passages asked of the person it was made with. */
  scope: ReadonlySet<string> | null;
  at: number;
  asked: ReadonlySet<string> | null;
}

const kept = new WeakMap<LanguageState, Kept>();

/**
 * The kept plan and scopes of a state the fold applies events to, brought
 * up to its revision from the change log; null for a published copy or a
 * state nothing was folded into, which are planned once each.
 */
function keptOf(state: LanguageState): Kept | null {
  const now = stateRevision(state);
  if (now === 0 || liveStateOf(state) !== state) return null;
  let k = kept.get(state);
  if (!k) kept.set(state, (k = { revision: now, files: null, scopes: new Map() }));
  else if (k.revision !== now) {
    const changes = fileChangesSince(state, k.revision);
    const all = !changes || changes.includes('all');
    if (k.files && (all || !patchFiles(k.files, state, changes as readonly Exclude<FileTouch, 'all'>[]))) k.files = null;
    for (const [actorId, s] of k.scopes) {
      if (all || !s.worked) s.worked = null;
      else growWorked(state, actorId, s.worked, changes as readonly Exclude<FileTouch, 'all'>[], s);
    }
    k.revision = now;
  }
  watchChanges(state, 'files', now);
  return k;
}

function keptFiles(state: LanguageState): KeptFiles {
  const f: KeptFiles = {
    plan: undefined as unknown as FilePlan,
    kinds: Array.from({ length: KINDS }, () => new Map<string, BlobRef>()),
    kindOf: new Map(), orderOf: new Map(), next: new Array<number>(KINDS).fill(0),
    voiced: new Set(), pending: new Set(), replaced: new Set()
  };
  walkFiles(state, (kind, hash, unitId, format, take, replaces) => {
    if (!f.kindOf.has(hash)) place(f, state, kind, hash, unitId, format, take, replaces);
  });
  for (const m of f.kinds) for (const ref of m.values()) if (ref.replaces) f.replaced.add(ref.replaces);
  f.plan = planWith(state, refsView(f), orderView(f), (hash) => state.blobs[hash], playedParts(Object.values(state.takes), f.replaced));
  return f;
}

function place(f: KeptFiles, state: LanguageState, kind: number, hash: string, unitId: string, format: BlobRef['format'] | null, take?: string, replaces?: string): BlobRef {
  const ref = refOf(state, hash, unitId, format, replaces);
  f.kinds[kind]!.set(hash, ref);
  f.kindOf.set(hash, kind);
  f.orderOf.set(hash, kind * SPAN + f.next[kind]!++);
  if (format === null) f.voiced.add(hash);
  if (take !== undefined && !state.takes[take]?.unitId) f.pending.add(take);
  return ref;
}

/**
 * Bring a kept plan up to `state` from what the events since touched, or
 * say it cannot (false) and leave it as it was: a file a full build would
 * now give another record, a take whose compose moves a file to its
 * passage, or one that may change which parts play. The answers of
 * `forScope` are patched with it.
 */
function patchFiles(f: KeptFiles, state: LanguageState, changes: readonly Exclude<FileTouch, 'all'>[]): boolean {
  type Placing = { kind: number; hash: string; unitId: string; format: BlobRef['format'] | null; take?: string };
  const placing: Placing[] = [];
  const placed = new Map<string, number>();
  const blobs = new Set<string>();
  for (const c of changes) {
    for (const t of c.takes) {
      if (f.pending.has(t)) return false;
      const take = f.replaced.size ? state.takes[t] : undefined;
      if (take && take.cardHashes.some((h) => f.replaced.has(h))) return false;
    }
    for (const a of c.added) {
      let moves = false;
      recordFiles(state, a.map, a.id, (kind, hash, unitId, format, take) => {
        const had = f.kindOf.get(hash) ?? placed.get(hash);
        if (had !== undefined) { moves ||= had > kind; return; }
        placed.set(hash, kind);
        placing.push(take !== undefined ? { kind, hash, unitId, format, take } : { kind, hash, unitId, format });
      });
      if (moves) return false;
    }
    for (const h of c.blobs) blobs.add(h);
  }
  const { plan } = f;
  const added: BlobRef[] = [];
  for (const p of placing) added.push(place(f, state, p.kind, p.hash, p.unitId, p.format, p.take));
  // A voice note's format is the log's: one set after its file was placed changes the file's ref.
  let reformatted = false;
  for (const h of blobs) {
    if (!f.voiced.has(h)) continue;
    const kind = f.kindOf.get(h)!;
    const ref = f.kinds[kind]!.get(h)!;
    const format = voiceFormat(state, h);
    if (ref.format !== format) { f.kinds[kind]!.set(h, { ...ref, format }); reformatted = true; }
  }
  const byOrder = (a: string, b: string) => f.orderOf.get(a)! - f.orderOf.get(b)!;
  for (const ref of added) {
    if (plan.aside.has(ref.hash)) continue;
    const list = plan.idx.own.get(ref.unitId);
    if (list) list.splice(placeAt(list, ref.hash, byOrder), 0, ref.hash);
    else plan.idx.own.set(ref.unitId, [ref.hash]);
  }
  if (reformatted) {
    plan.scoped.clear();
    plan.byScope = new WeakMap();
    return true;
  }
  const byRef = (a: BlobRef, b: BlobRef) => f.orderOf.get(a.hash)! - f.orderOf.get(b.hash)!;
  for (const hit of plan.scoped.values()) {
    for (const ref of added) if (!plan.aside.has(ref.hash) && hit.units.has(ref.unitId)) { hit.needed.add(ref.hash); blobs.add(ref.hash); }
    for (const h of blobs) {
      const ref = hit.needed.has(h) ? plan.refs.get(h) : undefined;
      if (!ref) continue;
      const at = placeAt(hit.stored, ref, byRef);
      const there = at > 0 && hit.stored[at - 1]!.hash === h;
      const stored = plan.verdict(h)?.stored === true;
      if (stored && !there) hit.stored.splice(at, 0, ref);
      else if (!stored && there) hit.stored.splice(at - 1, 1);
    }
  }
  return true;
}

/** Where `item` goes in a list sorted by `order`: after every entry that is not after it. */
function placeAt<T>(list: readonly T[], item: T, order: (a: T, b: T) => number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (order(list[mid]!, item) <= 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A person's worked-in passages after these changes: only recordings and takes added since can add one. */
function growWorked(state: LanguageState, actorId: string, worked: Set<string>, changes: readonly Exclude<FileTouch, 'all'>[], s: KeptScope): void {
  const size = worked.size;
  for (const c of changes) {
    for (const a of c.added) {
      const r = a.map === 'recordings' ? state.recordings[a.id] : undefined;
      if (r && r.actorId === actorId) worked.add(r.unitId);
    }
    for (const id of c.takes) {
      const t = state.takes[id];
      if (t && t.actorId === actorId && t.unitId) worked.add(t.unitId);
    }
  }
  if (worked.size !== size) s.scope = null;
}

/** The kinds' files in order, as a map. */
function refsView(f: KeptFiles): ReadonlyMap<string, BlobRef> {
  return mapView(f, (hash) => { const k = f.kindOf.get(hash); return k === undefined ? undefined : f.kinds[k]!.get(hash); }, (m) => m.values());
}

/** Each file's place, as a map in the same order. */
function orderView(f: KeptFiles): ReadonlyMap<string, number> {
  return mapView(f, (hash) => f.orderOf.get(hash), function* (m) { for (const hash of m.keys()) yield f.orderOf.get(hash)!; });
}

function mapView<V>(f: KeptFiles, get: (hash: string) => V | undefined, valuesOf: (m: Map<string, BlobRef>) => Iterable<V>): ReadonlyMap<string, V> {
  function* keys() { for (const m of f.kinds) yield* m.keys(); }
  function* values() { for (const m of f.kinds) yield* valuesOf(m); }
  function* entries(): Generator<[string, V]> { for (const m of f.kinds) for (const hash of m.keys()) yield [hash, get(hash)!]; }
  const view = {
    get size() { return f.kindOf.size; },
    get,
    has: (hash: string) => f.kindOf.has(hash),
    keys,
    values,
    entries,
    [Symbol.iterator]: entries,
    forEach(cb: (value: V, key: string, map: ReadonlyMap<string, V>) => void, thisArg?: unknown) {
      for (const [k, v] of entries()) cb.call(thisArg, v, k, view as unknown as ReadonlyMap<string, V>);
    }
  };
  return view as unknown as ReadonlyMap<string, V>;
}

/** The server's latest verdict says the bytes are there. */
export function isStored(state: LanguageState, hash: string): boolean {
  return state.blobs[hash]?.stored === true;
}

/**
 * Referenced, not confirmed intact, and present locally: upload these.
 * `localSizes`, when given, turns the confirmation's size into an integrity
 * check: a confirmed blob whose stored size differs from the file we have
 * did not land intact and is uploaded again (idempotent overwrite).
 */
export function deriveUploadWork(
  state: LanguageState,
  present: ReadonlySet<string>,
  localSizes?: ReadonlyMap<string, number>
): BlobRef[] {
  return uploadWorkOf(planOf(state), present, localSizes);
}

export function uploadWorkOf(plan: FilePlan, present: ReadonlySet<string>, localSizes?: ReadonlyMap<string, number>): BlobRef[] {
  // Only files on this phone can go up: look at those, not at every file the language names.
  return inOrder(plan, present, (ref) => {
    const verdict = plan.verdict(ref.hash);
    if (!verdict?.stored) return true;
    const local = localSizes?.get(ref.hash);
    return local !== undefined && local !== verdict.size;
  });
}

/**
 * Confirmed on the server, missing locally, and inside the offline scope:
 * download these (rule 10). `scope` is the set of unit ids the user keeps
 * offline; null means everything, which only a coordinator on wifi wants.
 */
export function deriveDownloadWork(
  state: LanguageState,
  present: ReadonlySet<string>,
  scope: ReadonlySet<string> | null = null
): BlobRef[] {
  return downloadWorkOf(planOf(state), present, scope);
}

export function downloadWorkOf(plan: FilePlan, present: ReadonlySet<string>, scope: ReadonlySet<string> | null = null): BlobRef[] {
  if (scope && scope.size === 0) return [];
  // A scope is a person's passages: look at their files, not at every file the language names.
  if (scope) return forScope(plan, scope).stored.filter((ref) => !present.has(ref.hash));
  return [...plan.refs.values()].filter((ref) => plan.verdict(ref.hash)?.stored === true && !present.has(ref.hash) && !plan.aside.has(ref.hash));
}

/**
 * Where the audio a passage needs lives, read once per call: each unit's
 * own files, and the material and key-term audio a passage inherits, by the
 * unit it is scoped to or for the whole language (rule 10). Looking these
 * up per passage made offline planning walk the whole language for every
 * passage (performance-audit.md item 6).
 */
interface AudioIndex {
  own: Map<string, string[]>;
  byScope: Map<string, string[]>;
  everywhere: string[];
}

function audioIndex(state: Pick<LanguageState, 'materials' | 'keyTerms' | 'unitTitleRecordings' | 'sharedLinks'>, refs: ReadonlyMap<string, BlobRef>, aside: ReadonlySet<string>): AudioIndex {
  const own = new Map<string, string[]>();
  const byScope = new Map<string, string[]>();
  const everywhere: string[] = [];
  const add = (map: Map<string, string[]>, key: string, hash: string) => {
    const list = map.get(key);
    if (list) list.push(hash); else map.set(key, [hash]);
  };
  // A part whose cleaned sound plays is not a passage's to fetch: its cleaned file is.
  for (const ref of refs.values()) if (!aside.has(ref.hash)) add(own, ref.unitId, ref.hash);
  for (const material of Object.values(state.materials)) {
    if (material.scope.stepId) continue;
    for (const field of Object.values(material.fields)) {
      const hash = field.value.blobHash;
      if (!hash) continue;
      if (material.scope.unitId) add(byScope, material.scope.unitId, hash); else everywhere.push(hash);
    }
  }
  for (const term of Object.values(state.keyTerms)) {
    for (const adjustment of Object.values(term.adjustments)) {
      if (!adjustment.blobHash) continue;
      if (term.unitScope.length === 0) everywhere.push(adjustment.blobHash);
      else for (const unitId of term.unitScope) add(byScope, unitId, adjustment.blobHash);
    }
    for (const a of Object.values(term.audioRenderings ?? {})) {
      if (term.unitScope.length === 0) everywhere.push(a.blobHash);
      else for (const unitId of term.unitScope) add(byScope, unitId, a.blobHash);
    }
  }
  // A voice note on a link goes where its word's recordings go (sharedKeyTerms.ts).
  for (const n of Object.values(state.sharedLinks?.notes ?? {})) {
    if (!n.blobHash) continue;
    const scope = state.keyTerms[n.a]?.unitScope ?? [];
    if (scope.length === 0) everywhere.push(n.blobHash);
    else for (const unitId of scope) add(byScope, unitId, n.blobHash);
  }
  // A voice note on a row has no word of its own to follow: every phone of the language keeps it.
  for (const n of Object.values(state.sharedLinks?.rowNotes ?? {})) if (n.blobHash) everywhere.push(n.blobHash);
  // Nor has a title said aloud: the map lists every passage, kept or not.
  for (const r of Object.values(state.unitTitleRecordings ?? {})) if (r.value.blobHash) everywhere.push(r.value.blobHash);
  return { own, byScope, everywhere };
}

/** One passage's audio, leaving out what the whole language shares (`everywhere`). */
function unitHashes(plan: FilePlan, unitId: string, into = new Set<string>()): Set<string> {
  for (const hash of plan.idx.own.get(unitId) ?? []) into.add(hash);
  for (const ancestor of unitAncestry(plan, unitId)) for (const hash of plan.idx.byScope.get(ancestor) ?? []) into.add(hash);
  return into;
}

/**
 * Every blob a set of units needs offline: their own audio plus the
 * reference audio, materials and key terms they inherit (rule 10).
 */
function scopedHashes(plan: FilePlan, scope: ReadonlySet<string>): Set<string> {
  const needed = new Set<string>();
  if (scope.size === 0) return needed;
  for (const unitId of scope) unitHashes(plan, unitId, needed);
  for (const hash of plan.idx.everywhere) needed.add(hash);
  return needed;
}

const scopes = new WeakMap<LanguageState, { revision: number; byActor: Map<string, ReadonlySet<string>> }>();

/**
 * The units a person needs offline by default: everything they are asked to
 * record or review, plus everything they have recorded or composed in.
 * Explicit "keep offline" choices are unioned in by the app.
 *
 * Read-only, and the same Set while it holds, so `forScope` answers from
 * what it worked out for it. For a state the fold applies events to, the
 * passages worked in are patched from the change log and those asked of
 * the person read from their requests (`unitsAskedOf`): neither walks the
 * language after a change.
 */
export function defaultOfflineScope(state: LanguageState, actorId: string): ReadonlySet<string> {
  const k = keptOf(state);
  if (k) {
    let s = k.scopes.get(actorId);
    if (!s) k.scopes.set(actorId, (s = { worked: null, scope: null, at: -1, asked: null }));
    if (s.scope && s.at === k.revision) return s.scope;
    const asked = unitsAskedOf(state, actorId);
    if (!s.worked) { s.worked = workedBy(state, actorId); s.scope = null; }
    if (!s.scope || !s.asked || !sameMembers(asked, s.asked)) {
      const units = new Set(asked);
      for (const u of s.worked) units.add(u);
      s.scope = units;
      s.asked = asked;
    }
    s.at = k.revision;
    return s.scope;
  }
  // Asked after every change by the workers and the reclaimer; it reads every recording, so once per revision.
  const revision = stateRevision(state);
  let hit = scopes.get(state);
  if (!hit || hit.revision !== revision) scopes.set(state, (hit = { revision, byActor: new Map() }));
  let scope = hit.byActor.get(actorId);
  if (!scope) {
    const units = unitsAskedOf(state, actorId);
    for (const u of workedBy(state, actorId)) units.add(u);
    hit.byActor.set(actorId, (scope = units));
  }
  return scope;
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** Passages this person recorded or composed in, from what the state holds. */
export function workedBy(state: LanguageState, actorId: string): Set<string> {
  const units = new Set<string>();
  for (const r of Object.values(state.recordings)) if (r.actorId === actorId) units.add(r.unitId);
  for (const t of Object.values(state.takes)) if (t.actorId === actorId && t.unitId) units.add(t.unitId);
  return units;
}

/** What losing files from this device means for one language (decisions.md 92). */
export interface LostFilesView {
  /** The server has these, so nothing is lost there; kept passages download them again. */
  safe: number;
  /** The server never confirmed these: they may exist nowhere else. */
  unsent: number;
  /** Passages that had an unsent file among the lost, in the order first lost, each once. */
  unitIds: string[];
}

/**
 * Sort lost hashes by what the language knows of them. A hash this language
 * does not name (another language's recording, a source's or a guide's
 * file) counts in neither total; the caller still counts it as lost.
 */
export function lostFilesView(state: LanguageState, hashes: Iterable<string>): LostFilesView {
  return lostFilesOf(planOf(state), hashes);
}

/** `nearby`: files a teammate's phone sent here (the ledger's marks), which are not this person's to record again, so they count in neither total (decision 92, docs/nearby-sync-plan.md 5.4). */
export function lostFilesOf(plan: FilePlan, hashes: Iterable<string>, nearby?: ReadonlySet<string>): LostFilesView {
  const out: LostFilesView = { safe: 0, unsent: 0, unitIds: [] };
  const units = new Set<string>();
  for (const hash of hashes) {
    const ref = plan.refs.get(hash);
    if (!ref || nearby?.has(hash)) continue;
    if (plan.verdict(hash)?.stored) { out.safe++; continue; }
    out.unsent++;
    if (ref.unitId && !units.has(ref.unitId)) { units.add(ref.unitId); out.unitIds.push(ref.unitId); }
  }
  return out;
}

/**
 * Local files this device may delete to reclaim space: referenced by this
 * language, confirmed intact on the server (so they can come back), outside
 * the offline scope, and not upload work. Everything else is protected:
 * unsynced recordings, explicit offline selections, and files of other
 * languages (which this state cannot see, so it never names them).
 */
export function evictableOf(plan: FilePlan, present: ReadonlySet<string>, scope: ReadonlySet<string> | null, localSizes?: ReadonlyMap<string, number>): BlobRef[] {
  // Only a file on this phone can be deleted: look at those. Kept passages need theirs; a file
  // going up stays (a stored file goes up again only when its size here differs from the server's).
  const needed = scope ? (scope.size === 0 ? new Set<string>() : forScope(plan, scope).needed) : null;
  return inOrder(plan, present, (ref) => {
    const verdict = plan.verdict(ref.hash);
    if (!verdict?.stored) return false;
    if (!needed || needed.has(ref.hash)) return false;
    const local = localSizes?.get(ref.hash);
    return local === undefined || local === verdict.size;
  });
}

/** Why a passage is kept on this phone; null when it is not. */
type OfflineReason = 'asked' | 'worked' | 'chosen';

/**
 * What a passage has on this phone for use without a connection. Text,
 * status and history are always here once its language is open (the whole
 * language syncs); audio is here only for passages in the offline scope.
 */
export interface UnitOffline {
  reason: OfflineReason | null;
  /** Audio files this passage plays: its recordings and what it inherits. */
  audio: number;
  /** Of those, how many are on this phone now. */
  here: number;
  /** Not here and on the server: what a download would still fetch. */
  toFetch: number;
  /** Bytes of `toFetch`, from the server's confirmations. */
  bytesToFetch: number;
  /** Not here and not on the server yet (someone else has not sent it): no download can help. */
  notSent: number;
  /** Kept, and every file that can be fetched is here. */
  ready: boolean;
  /** Which of these files other passages may play too; absent when none. `countTogether` counts them once. */
  shared?: SharedFiles;
}

/**
 * The files of a passage's counts that are not its alone, by hash: material and key words' recordings of an outline
 * section, of several passages or of the whole language. Each is among the passage's own counts as well.
 */
export interface SharedFiles {
  here: readonly string[];
  toFetch: readonly string[];
  notSent: readonly string[];
}

/** Why a person keeps passages: those asked of them, and those they keep by default (asked of them or worked in). */
export interface OfflineReasons {
  mine: ReadonlySet<string>;
  asked: ReadonlySet<string>;
}

/** Counts for each passage's audio on this phone, kept or not (a map's rows), reading the language's audio once. */
export function offlineCountsOf(
  plan: FilePlan,
  unitIds: Iterable<string>,
  present: ReadonlySet<string>,
  chosen: ReadonlySet<string>,
  why: OfflineReasons
): Map<string, UnitOffline> {
  // What the whole language shares is the same for every passage: look it up once.
  const everywhere = new Set(plan.idx.everywhere);
  const everywhereCount = tally(plan, everywhere, present);
  const everywhereFiles = everywhere.size ? sharedOf(everywhereCount) : undefined;
  const out = new Map<string, UnitOffline>();
  for (const unitId of unitIds) {
    if (out.has(unitId)) continue;
    const reason: OfflineReason | null = why.asked.has(unitId) ? 'asked' : why.mine.has(unitId) ? 'worked' : chosen.has(unitId) ? 'chosen' : null;
    const own = unitHashes(plan, unitId);
    for (const hash of everywhere) own.delete(hash);
    const scoped = new Set<string>();
    for (const at of unitAncestry(plan, unitId)) for (const hash of plan.idx.byScope.get(at) ?? []) if (own.delete(hash)) scoped.add(hash);
    const c = tally(plan, own, present);
    // Few passages have audio of an outline section's or a key word's own; the rest share one list, the language's.
    const s = scoped.size ? tally(plan, [...everywhere, ...scoped], present) : everywhereCount;
    const audio = own.size + scoped.size + everywhere.size;
    const toFetch = c.toFetch.length + s.toFetch.length;
    out.set(unitId, {
      reason, audio, here: c.here.length + s.here.length, toFetch, bytesToFetch: c.bytesToFetch + s.bytesToFetch,
      notSent: c.notSent.length + s.notSent.length, ready: reason !== null && toFetch === 0,
      ...(scoped.size ? { shared: sharedOf(s) } : everywhereFiles ? { shared: everywhereFiles } : {})
    });
  }
  return out;
}

const sharedOf = (s: SharedFiles): SharedFiles => ({ here: s.here, toFetch: s.toFetch, notSent: s.notSent });

function tally(plan: FilePlan, hashes: Iterable<string>, present: ReadonlySet<string>): { [K in keyof SharedFiles]: string[] } & { bytesToFetch: number } {
  const out = { here: [] as string[], toFetch: [] as string[], notSent: [] as string[], bytesToFetch: 0 };
  for (const hash of hashes) {
    const verdict = plan.verdict(hash);
    if (present.has(hash)) out.here.push(hash);
    else if (verdict?.stored) { out.toFetch.push(hash); out.bytesToFetch += verdict.size; }
    else out.notSent.push(hash);
  }
  return out;
}

/**
 * Passages' audio counted together, as one download: a file several of them play counts once (`UnitOffline.shared`).
 * Adding the passages' own counts counted a key word's recording once for each passage of a book.
 */
export function countTogether(units: Iterable<Pick<UnitOffline, 'here' | 'toFetch' | 'notSent' | 'shared'>>): { here: number; toFetch: number; notSent: number } {
  const own = { here: 0, toFetch: 0, notSent: 0 };
  const shared = { here: new Set<string>(), toFetch: new Set<string>(), notSent: new Set<string>() };
  for (const u of units) for (const k of ['here', 'toFetch', 'notSent'] as const) {
    own[k] += u[k] - (u.shared?.[k].length ?? 0);
    for (const hash of u.shared?.[k] ?? []) shared[k].add(hash);
  }
  return { here: own.here + shared.here.size, toFetch: own.toFetch + shared.toFetch.size, notSent: own.notSent + shared.notSent.size };
}

/**
 * The audio files on this phone that each passage plays, by hash: its recordings and what it inherits, as its counts
 * have them (`UnitOffline.here`). A file several passages play is named by each, so a caller adding sizes up counts
 * it once.
 */
export function filesHereOf(plan: FilePlan, unitIds: Iterable<string>, present: ReadonlySet<string>): Map<string, string[]> {
  const everywhere = plan.idx.everywhere.filter((hash) => present.has(hash));
  const out = new Map<string, string[]>();
  for (const unitId of unitIds) {
    const files = new Set(everywhere);
    for (const hash of unitHashes(plan, unitId)) if (present.has(hash)) files.add(hash);
    out.set(unitId, [...files]);
  }
  return out;
}

/** The whole offline scope at a glance: how many kept passages are ready, and what is left to fetch. */
export interface OfflineSummary {
  kept: number;
  ready: number;
  /** Kept passages that chose to be kept, as opposed to asked of the person or worked in. */
  chosen: number;
  filesToFetch: number;
  bytesToFetch: number;
  /** Files no download can bring yet: not sent by whoever recorded them. */
  notSent: number;
  /**
   * Files of these passages already on this device, kept or not: what tells
   * a book with nothing left to fetch from a book nobody has recorded (a
   * book's line after its passages were let go and their files stayed).
   */
  filesHere: number;
}

export function offlineSummary(
  state: LanguageState,
  present: ReadonlySet<string>,
  actorId: string,
  chosen: ReadonlySet<string>
): OfflineSummary {
  return offlineSummaryOf(planOf(state), present, chosen, { mine: defaultOfflineScope(state, actorId), asked: unitsAskedOf(state, actorId) });
}

export function offlineSummaryOf(plan: FilePlan, present: ReadonlySet<string>, chosen: ReadonlySet<string>, why: OfflineReasons): OfflineSummary {
  const scope = new Set(why.mine);
  for (const u of chosen) scope.add(u);
  const out: OfflineSummary = { kept: 0, ready: 0, chosen: 0, filesToFetch: 0, bytesToFetch: 0, notSent: 0, filesHere: 0 };
  // Per passage, so a file two passages share is counted under each; the totals below are by file.
  for (const u of offlineCountsOf(plan, scope, present, chosen, why).values()) {
    out.kept++;
    if (u.ready) out.ready++;
    if (u.reason === 'chosen') out.chosen++;
  }
  for (const hash of scopedHashes(plan, scope)) {
    if (present.has(hash)) { out.filesHere++; continue; }
    const verdict = plan.verdict(hash);
    if (verdict?.stored) { out.filesToFetch++; out.bytesToFetch += verdict.size; }
    else out.notSent++;
  }
  return out;
}

/** The most one file may be: what the Worker takes and the audio converter aims under. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** Bits per second a recording is made at (decision 106); the converter's ceiling too. */
export const RECORDING_BITRATE = 128_000;

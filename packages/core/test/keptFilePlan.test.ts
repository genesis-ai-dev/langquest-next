import fc from 'fast-check';
import { defaultOfflineScope, downloadWorkOf, evictableOf, filePlanOf, forScope, uploadWorkOf } from '../src/blobs';
import { markChanged, publishedCopy } from '../src/changes';
import type { AnyEvent, EventType } from '../src/events';
import { applyLanguageEvent, foldLanguage } from '../src/reducer';
import { emptyLanguageState, type LanguageState } from '../src/state';
import { buildFixture, buildRecordFixture, buildStep11Fixture } from './fixtures';

/**
 * The file plan and default offline scopes of a language held in memory are
 * kept between changes and patched from the change log
 * (docs/decisions/2026-12-16-the-file-plan-is-patched-from-the-change-log.md).
 * Whatever the order events arrive in, a patched plan must list the same
 * files in the same order as a plan built from nothing: a file a patch
 * misses is one a phone never fetches or never sends.
 */

const hlc = (n: number, device: string) => `${String(1_765_000_000_000 + n * 1000).padStart(15, '0')}:000000:${device}`;

/**
 * The cases a patch could get wrong: a review, a response and a key word's
 * voice note naming a take not composed yet, a take archived before it was
 * composed, a take composed again earlier for another passage, a file a
 * review named first and a recording names again, a
 * recording replaced by an earlier one under its id, ids JavaScript keeps
 * in number order, a voice note's format set after its file, a part's
 * cleaned sound and the takes that still play the part, verdicts, and the
 * passages a person is asked about or worked in.
 */
function fileEvents(): AnyEvent[] {
  const events: AnyEvent[] = [];
  let n = 0;
  const e = (actorId: string, type: EventType, payload: unknown, at?: number, device = actorId) => {
    n += 1;
    events.push({ id: `fp${String(n).padStart(3, '0')}`, type, orgId: 'org1', streamId: 'L1', actorId, deviceId: device, hlc: hlc(at ?? 500 + n, device), payload, serverSeq: 3000 + n } as AnyEvent);
  };
  e('lead', 'v1.UnitAdded', { unitId: 'bk', parentUnitId: null, kind: 'book', label: 'Book', order: 'y0' });
  for (const u of ['u1', 'u2', 'u3']) e('lead', 'v1.UnitAdded', { unitId: u, parentUnitId: 'bk', kind: 'passage', label: u, order: `y${u}` });
  e('lead', 'v1.UnitAdded', { unitId: 'u4', parentUnitId: null, kind: 'passage', label: 'u4', order: 'yu4' });
  e('lead', 'v1.MaterialDefined', { materialId: 'mbk', kind: 'tg', title: 'Book notes', scope: { unitId: 'bk' } });
  e('lead', 'v1.MaterialFieldSet', { materialId: 'mbk', fieldId: 'f', text: '', blobHash: 'vm1' });
  e('lead', 'v1.KeyTermDefined', { termId: 'ktf', term: 'Word', gloss: 'A word', unitScope: ['u2'] });
  e('t1', 'v1.KeyTermAdjusted', { termId: 'ktf', adjustmentId: 'adjf', note: 'Said so.', duringTakeId: 'tQ', blobHash: 'vk1' });
  e('t1', 'v1.TakeComposed', { takeId: 'tA', unitId: 'u1', cardHashes: ['p1', 'p2'], parentTakeId: null });
  e('t2', 'v1.TakeComposed', { takeId: 'tB', unitId: 'u2', cardHashes: ['p3'], parentTakeId: null });
  e('t1', 'v1.TakeArchived', { takeId: 'tC' });
  e('t1', 'v1.TakeComposed', { takeId: 'tC', unitId: 'u3', cardHashes: ['p4'], parentTakeId: null });
  e('me', 'v1.TakeComposed', { takeId: 'tM', unitId: 'u4', cardHashes: ['p7'], parentTakeId: null });
  e('t1', 'v1.RecordingAdded', { recordingId: 'rc1', unitId: 'u1', kind: 'target', cards: [{ hash: 'p1', durationMs: 900 }, { hash: 'p2', durationMs: 900 }] });
  e('t2', 'v1.RecordingAdded', { recordingId: 'rc2', unitId: 'u2', kind: 'target', cards: [{ hash: 'p3', durationMs: 900 }, { hash: 'p5', durationMs: 900, format: 'm4a' }] });
  e('t1', 'v1.RecordingAdded', { recordingId: 'rc3', unitId: 'u3', kind: 'target', cards: [{ hash: 'p4', durationMs: 900 }] });
  // The same id, earlier: it replaces the first wherever it arrives.
  e('t2', 'v1.RecordingAdded', { recordingId: 'rc3', unitId: 'u2', kind: 'target', cards: [{ hash: 'p9', durationMs: 900 }] }, 1);
  e('t2', 'v1.RecordingAdded', { recordingId: '7', unitId: 'u2', kind: 'target', cards: [{ hash: 'p6', durationMs: 900 }] });
  e('me', 'v1.RecordingAdded', { recordingId: 'rcm', unitId: 'u4', kind: 'target', cards: [{ hash: 'p7', durationMs: 900 }] });
  e('r1', 'v1.ReviewRecorded', { reviewId: 'rvf1', takeId: 'tA', kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Verse 2', commentBlobHash: 'vc1' });
  e('r1', 'v1.ReviewRecorded', { reviewId: 'rvf2', takeId: 'tQ', kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Slower', commentBlobHash: 'vc2' });
  e('bt1', 'v1.ReviewRecorded', { reviewId: 'rvf3', takeId: 'tB', kindId: 'bt', outcome: 'recorded', via: 'app', artifacts: [{ hash: 'art1', durationMs: 900, format: 'm4a' }, { hash: 'p3', durationMs: 900 }] });
  e('t2', 'v1.TakeComposed', { takeId: 'tQ', unitId: 'u3', cardHashes: ['p8'], parentTakeId: null });
  e('t1', 'v1.RecordingAdded', { recordingId: 'rc4', unitId: 'u1', kind: 'target', cards: [{ hash: 'vc1', durationMs: 900 }] });
  // The same take composed again, earlier: it moves to another passage, with the files its review and response name.
  e('me', 'v1.TakeComposed', { takeId: 'tB', unitId: 'u4', cardHashes: ['p11'], parentTakeId: null }, 2);
  e('t2', 'v1.ResponseRecorded', { takeId: 'tB', respondsToTakeId: 'tA', blobHash: 'vr2' });
  e('t1', 'v1.ResponseRecorded', { takeId: 'tR', respondsToTakeId: 'tA', blobHash: 'vr1' });
  e('t1', 'v1.TakeComposed', { takeId: 'tR', unitId: 'u1', cardHashes: ['p10'], parentTakeId: 'tA' });
  e('t1', 'v1.NoteAdded', { noteId: 'nxf1', unitId: 'u1', anchor: { kind: 'passage' }, text: 'Listen.', blobHash: 'vn1' });
  e('t1', 'v1.AudioFormatSet', { hash: 'vn1', format: 'wav' });
  e('t2', 'v1.NoteAdded', { noteId: '12', unitId: 'u2', anchor: { kind: 'passage' }, text: 'Here.', blobHash: 'vn2' });
  e('t2', 'v1.DepartureRecorded', { departureId: 'dxf1', unitId: 'u3', type: 'skip', kindId: 'peer', reason: 'Nobody to ask.', reasonBlobHash: 'vd1' });
  e('lead', 'v2.RequestMade', { requestId: 'qxf1', unitId: 'u3', takeId: 'tC', what: 'review', kindId: 'peer', profileId: 'me', noteBlobHash: 'vq1' });
  e('lead', 'v1.RequestWithdrawn', { requestId: 'qxf1' });
  e('lead', 'v1.RequestMade', { requestId: 'qxf2', unitId: 'u2', what: 'record', profileId: 'me' });
  // A part's cleaned sound: the part is set aside unless a version or draft not deleted still plays it.
  e('t1', 'v1.CardCleanUpSet', { unitId: 'u1', hash: 'p1', use: 'cleaned', cleanedHash: 'p1c', cleanedFormat: 'm4a', tool: 'dfn3', limitDb: 12 });
  e('t1', 'v1.TakeArchived', { takeId: 'tA' });
  e('t1', 'v1.TakeComposed', { takeId: 'tD', unitId: 'u1', cardHashes: ['p1'], parentTakeId: null });
  for (const h of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'vc1', 'vc2', 'art1', 'vr1', 'vr2', 'vn1', 'p11', 'vd1', 'vq1', 'p1c', 'vm1', 'vk1']) e('service', 'v1.BlobStored', { hash: h, size: 100 });
  e('service', 'v1.BlobInvalidated', { hash: 'p3' });
  return events;
}

const POOL: AnyEvent[] = [...buildFixture(), ...buildStep11Fixture(), ...buildRecordFixture(), ...fileEvents()];
const ACTORS = ['lead', 't1', 't2', 'r1', 'r2', 'bt1', 'me'];
const PRESENT: ReadonlySet<string> = new Set(['p1', 'p5', 'vc1', 'vn1', 'p9', 'art1', 'c1', 'c9', 'b1']);
// The same Sets every time, as the session asks: their answers are kept and patched with the plan. With
// one person's scope they are the four a plan keeps answers for, so an answer outlives the changes after it.
const CHOSEN: readonly ReadonlySet<string>[] = [new Set(['u1', 'u2']), new Set(['u3', 'luke1']), new Set(['bk', 'u4', 'ghost'])];

const byKey = <V>(m: ReadonlyMap<string, V>) => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** Everything a phone reads from the plan and the default scopes, as one comparable value. */
function fileViews(state: LanguageState) {
  const plan = filePlanOf(state);
  const scopes = ACTORS.map((a) => defaultOfflineScope(state, a));
  const lists = (scope: ReadonlySet<string>) => ({
    needed: [...forScope(plan, scope).needed].sort(),
    stored: forScope(plan, scope).stored.map((r) => r.hash),
    down: downloadWorkOf(plan, PRESENT, scope).map((r) => r.hash),
    evict: evictableOf(plan, PRESENT, scope).map((r) => r.hash)
  });
  return {
    refs: [...plan.refs.entries()],
    size: plan.refs.size,
    order: [...plan.order.keys()],
    aside: [...plan.aside].sort(),
    own: byKey(plan.idx.own),
    byScope: byKey(plan.idx.byScope),
    everywhere: plan.idx.everywhere,
    scopes: scopes.map((s) => [...s].sort()),
    mine: lists(defaultOfflineScope(state, 'me')),
    chosen: CHOSEN.map(lists),
    all: downloadWorkOf(plan, PRESENT, null).map((r) => r.hash),
    up: uploadWorkOf(plan, PRESENT).map((r) => r.hash)
  };
}

/** The same from nothing: a plain copy no cache has seen. */
const rebuilt = (reference: LanguageState) => fileViews({ ...reference });

type Step = 'skip' | 'ask' | 'mark' | 'copy';

describe('the file plan kept between changes', () => {
  it('the file events are valid', () => {
    expect(Object.keys(foldLanguage(fileEvents(), emptyLanguageState()).invalidEvents)).toEqual([]);
  });

  it('lists what a full build lists, in its order, after every event in any order, with repeats', () => {
    const steps = fc.constantFrom<Step>('skip', 'skip', 'ask', 'ask', 'mark', 'copy');
    const order = fc
      .tuple(fc.shuffledSubarray(POOL.map((_, i) => i), { minLength: POOL.length, maxLength: POOL.length }), fc.array(fc.nat(POOL.length - 1), { maxLength: 40 }))
      .chain(([all, extra]) => fc.shuffledSubarray([...all, ...extra], { minLength: all.length + extra.length, maxLength: all.length + extra.length }));
    fc.assert(
      fc.property(order.chain((o) => fc.array(steps, { minLength: o.length, maxLength: o.length }).map((s) => o.map((i, k) => [i, s[k]!] as const))), (run) => {
        const live = emptyLanguageState();
        const reference = emptyLanguageState();
        for (const [i, step] of run) {
          applyLanguageEvent(live, POOL[i]!);
          applyLanguageEvent(reference, POOL[i]!);
          if (step === 'skip') continue;
          // A phone that brought records in from disk, or let them go: the next ask rebuilds.
          if (step === 'mark') markChanged(live);
          const state = step === 'copy' ? publishedCopy(live) : live;
          expect(fileViews(state)).toEqual(rebuilt(reference));
          // A kept plan numbers its files by kind; the numbers still run in the order it lists them.
          const numbers = [...filePlanOf(live).order.values()];
          expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
        }
        expect(fileViews(live)).toEqual(rebuilt(reference));
      }),
      { numRuns: 20 }
    );
  });

  it('keeps one plan and one scope Set while they can be patched', () => {
    const live = foldLanguage(fileEvents(), emptyLanguageState());
    const plan = filePlanOf(live);
    const mine = defaultOfflineScope(live, 'me');
    applyLanguageEvent(live, { id: 'k1', type: 'v1.RecordingAdded', orgId: 'org1', streamId: 'L1', actorId: 't2', deviceId: 't2', hlc: hlc(900, 't2'), serverSeq: 9001, payload: { recordingId: 'rck', unitId: 'u2', kind: 'target', cards: [{ hash: 'pk', durationMs: 900 }] } } as AnyEvent);
    expect(filePlanOf(live)).toBe(plan);
    expect(plan.refs.has('pk')).toBe(true);
    // Somebody else's recording leaves this person's scope as it was: the same Set.
    expect(defaultOfflineScope(live, 'me')).toBe(mine);
    applyLanguageEvent(live, { id: 'k2', type: 'v1.RecordingAdded', orgId: 'org1', streamId: 'L1', actorId: 'me', deviceId: 'me', hlc: hlc(901, 'me'), serverSeq: 9002, payload: { recordingId: 'rck2', unitId: 'u1', kind: 'target', cards: [{ hash: 'pk2', durationMs: 900 }] } } as AnyEvent);
    expect(defaultOfflineScope(live, 'me')).not.toBe(mine);
    expect(defaultOfflineScope(live, 'me').has('u1')).toBe(true);
    // A unit added may change where a passage's files are inherited from: the next ask builds the plan again.
    applyLanguageEvent(live, { id: 'k3', type: 'v1.UnitAdded', orgId: 'org1', streamId: 'L1', actorId: 'lead', deviceId: 'lead', hlc: hlc(902, 'lead'), serverSeq: 9003, payload: { unitId: 'u5', parentUnitId: 'bk', kind: 'passage', label: 'u5', order: 'yu5' } } as AnyEvent);
    expect(filePlanOf(live)).not.toBe(plan);
  });

  it('works out again an answer it stopped keeping, not the answer from before the change', () => {
    const live = foldLanguage(fileEvents(), emptyLanguageState());
    const first = new Set(['u2']);
    const plan = filePlanOf(live);
    expect(forScope(plan, first).needed.has('pz')).toBe(false);
    // Four more scopes: the plan keeps answers for four, so the first is dropped and no longer patched.
    for (const u of ['u1', 'u3', 'u4', 'bk']) forScope(plan, new Set([u]));
    applyLanguageEvent(live, { id: 'z1', type: 'v1.RecordingAdded', orgId: 'org1', streamId: 'L1', actorId: 't2', deviceId: 't2', hlc: hlc(950, 't2'), serverSeq: 9050, payload: { recordingId: 'rcz', unitId: 'u2', kind: 'target', cards: [{ hash: 'pz', durationMs: 900 }] } } as AnyEvent);
    expect(filePlanOf(live)).toBe(plan);
    expect(forScope(plan, first).needed.has('pz')).toBe(true);
  });
});

describe('a work list after one change', () => {
  /** A language of `passages` passages, each recorded and reviewed, with a few requests to one person. */
  function language(passages: number): { state: LanguageState; next: () => AnyEvent } {
    const events: AnyEvent[] = [];
    let n = 0;
    const e = (actorId: string, type: EventType, payload: unknown) => {
      n += 1;
      const event = { id: `w${n}`, type, orgId: 'org1', streamId: 'L1', actorId, deviceId: actorId, hlc: hlc(n, actorId), payload, serverSeq: n } as AnyEvent;
      events.push(event);
      return event;
    };
    for (let p = 0; p < passages; p++) {
      const unitId = `p${p}`;
      const who = `t${p % 20}`;
      e('lead', 'v1.UnitAdded', { unitId, parentUnitId: null, kind: 'passage', label: unitId, order: `p${String(p).padStart(6, '0')}` });
      e(who, 'v1.RecordingAdded', { recordingId: `rc${p}`, unitId, kind: 'target', cards: [{ hash: `c${p}`, durationMs: 900 }] });
      e(who, 'v1.TakeComposed', { takeId: `k${p}`, unitId, cardHashes: [`c${p}`], parentTakeId: null });
      e('service', 'v1.BlobStored', { hash: `c${p}`, size: 100 });
      e('r1', 'v1.ReviewRecorded', { reviewId: `rv${p}`, takeId: `k${p}`, kindId: 'peer', outcome: 'looks_good', via: 'app' });
      if (p % 100 === 7) e('lead', 'v1.RequestMade', { requestId: `q${p}`, unitId, what: 'review', kindId: 'peer', profileId: 'me' });
    }
    const state = foldLanguage(events, emptyLanguageState());
    let k = 0;
    const next = () => {
      k += 1;
      n += 1;
      return { id: `x${k}`, type: 'v1.RecordingAdded', orgId: 'org1', streamId: 'L1', actorId: 't3', deviceId: 't3', hlc: hlc(n, 't3'), serverSeq: n, payload: { recordingId: `rx${k}`, unitId: `p${(k * 37) % passages}`, kind: 'target', cards: [{ hash: `cx${k}`, durationMs: 900 }] } } as AnyEvent;
    };
    return { state, next };
  }

  it('patches the plan and the scope, not every file the language names', () => {
    // Why: the download worker makes a list after every change it hears of.
    // Built from nothing each time, one list cost about 12 ms at 10,000
    // passages on a Mac, and the large fleet runs spent most of their time
    // there (fleet-simulation.md, What it found).
    const list = (state: LanguageState) => downloadWorkOf(filePlanOf(state), PRESENT, defaultOfflineScope(state, 'me')).length;
    const time = (rounds: number, ask: (state: LanguageState) => number) => {
      const { state, next } = language(1500);
      ask(state);
      const t0 = performance.now();
      for (let i = 0; i < rounds; i++) {
        applyLanguageEvent(state, next());
        ask(state);
      }
      return performance.now() - t0;
    };
    // A plain copy is planned from nothing, as every list was.
    const built = time(20, (s) => list({ ...s }));
    const kept = time(20, list);
    expect(kept).toBeLessThan(built / 4);
  });
});

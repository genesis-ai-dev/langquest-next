import fc from 'fast-check';
import { filePlanOf } from '../src/blobs';
import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { removableOf } from '../src/finishedAudio';
import { foldLanguage } from '../src/reducer';
import { emptyLanguageState } from '../src/state';

/**
 * Why: a person removes offline content by hand, for a passage, a book, a language or an organization, and the phone
 * may hold the only copy of a recording. A removal that takes one the server lacks loses someone's work for good
 * (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md).
 */
let n = 0;
const ev = <T extends EventType>(type: T, payload: EventPayloads[T], actorId = 't1'): AnyEvent => {
  n += 1;
  return { id: `m${String(n).padStart(4, '0')}`, type, orgId: 'org1', streamId: 'L1', actorId, deviceId: 'dA', hlc: `0017000003${String(n).padStart(4, '0')}:000000:dA`, payload } as AnyEvent;
};
const passage = (u: string, parentUnitId: string | null = null) => [
  ev('v1.UnitAdded', { unitId: u, parentUnitId, kind: 'passage', label: u, order: u }),
  ev('v1.RecordingAdded', { recordingId: `r-${u}`, unitId: u, kind: 'target', cards: [{ hash: `${u}a`, durationMs: 1000 }, { hash: `${u}b`, durationMs: 1000 }] }),
  ev('v1.TakeComposed', { takeId: `t-${u}`, unitId: u, cardHashes: [`${u}a`, `${u}b`], parentTakeId: null }),
  ev('v1.TakeSubmitted', { takeId: `t-${u}` })
];
const stored = (hash: string, size = 100) => ev('v1.BlobStored', { hash, size }, 'service');
const plan = (events: AnyEvent[]) => filePlanOf(foldLanguage(events, emptyLanguageState()));
const remove = (events: AnyEvent[], here: string[], units: string[] | 'all', scope: string[] = []) => {
  const sizes = new Map(here.map((h) => [h, 100]));
  const r = removableOf(plan(events), new Set(here), new Set(scope), units, sizes);
  return { files: r.files.map((f) => f.hash).sort(), waiting: r.waiting.sort() };
};
const two = () => [...passage('p1'), ...passage('p2')];
const all = ['p1a', 'p1b', 'p2a', 'p2b'];

describe('what a removal by hand may delete', () => {
  it('is the files of the passages asked about, and no others', () => {
    const events = [...two(), ...all.map((h) => stored(h))];
    expect(remove(events, all, ['p1'])).toEqual({ files: ['p1a', 'p1b'], waiting: [] });
    expect(remove(events, all, 'all')).toEqual({ files: all, waiting: [] });
  });

  it('is nothing of a passage with a file the server has not confirmed, which it names', () => {
    const events = [...two(), stored('p1a'), stored('p2a'), stored('p2b')];
    expect(remove(events, all, ['p1'])).toEqual({ files: [], waiting: ['p1'] });
    expect(remove(events, all, 'all')).toEqual({ files: ['p2a', 'p2b'], waiting: ['p1'] });
  });

  it('is nothing of a passage the server holds at another size, or whose size is not known here', () => {
    const events = [...two(), stored('p1a'), stored('p1b', 60), stored('p2a'), stored('p2b')];
    expect(remove(events, all, 'all')).toEqual({ files: ['p2a', 'p2b'], waiting: ['p1'] });
    expect(removableOf(plan([...passage('p1'), stored('p1a'), stored('p1b')]), new Set(['p1a', 'p1b']), new Set(), ['p1'], new Map([['p1a', 100]])))
      .toEqual({ files: [], waiting: ['p1'] });
  });

  it('is not a voice note that belongs to no passage and has not uploaded', () => {
    const title = 'd'.repeat(64);
    const said = [...passage('p1'), ev('v1.UnitTitleRecordingSet', { unitId: 'p1', blobHash: title, durationMs: 5 }), stored('p1a'), stored('p1b')];
    const here = [title, 'p1a', 'p1b'];
    expect(remove(said, here, 'all')).toEqual({ files: ['p1a', 'p1b'], waiting: [] });
    expect(remove([...said, stored(title)], here, 'all').files).toEqual([title, 'p1a', 'p1b']);
  });

  it('never holds a file the server is not sure to have, nor any of a passage with one, whatever is asked', () => {
    const units = ['u1', 'u2', 'u3', 'u4'];
    const files = units.flatMap((u) => [`${u}a`, `${u}b`]);
    const state = fc.record({
      // Per file: is it here, and what the server said: nothing, the right size, or another.
      files: fc.array(fc.record({ here: fc.boolean(), said: fc.constantFrom('nothing', 'right', 'other') }), { minLength: files.length, maxLength: files.length }),
      units: fc.oneof(fc.constant('all' as const), fc.subarray(units)),
      scope: fc.subarray(units)
    });
    fc.assert(fc.property(state, (s) => {
      const events = [...units.flatMap((u) => passage(u)), ...files.flatMap((h, i) => (s.files[i]!.said === 'nothing' ? [] : [stored(h, s.files[i]!.said === 'right' ? 100 : 7)]))];
      const here = files.filter((_, i) => s.files[i]!.here);
      const { files: gone, waiting } = remove(events, here, s.units, s.scope);
      const sure = new Set(files.filter((_, i) => s.files[i]!.said === 'right'));
      for (const hash of gone) {
        expect(sure.has(hash)).toBe(true);
        const unit = hash.slice(0, 2);
        expect(here.filter((h) => h.startsWith(unit)).every((h) => sure.has(h))).toBe(true);
        expect(s.units === 'all' || s.units.includes(unit)).toBe(true);
      }
      for (const u of waiting) expect(here.some((h) => h.startsWith(u) && !sure.has(h))).toBe(true);
    }), { numRuns: 300 });
  });
});

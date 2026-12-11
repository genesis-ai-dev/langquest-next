import { deliverRecording, type DeliveryDeps, type PendingFile, type RecordedCard } from '../src/recording/deliveryModel';
import type { JournalEntry } from '../src/recording/recordingJournalModel';

const target = { orgId: 'org', languageId: 'lang', unitId: 'passage' };

/** A journal, a store and a handler on a list of steps, so a test reads the order the save took. */
function world(over: Partial<DeliveryDeps> = {}) {
  const steps: string[] = [];
  const journal = new Map<string, JournalEntry>();
  const stored = new Set<string>();
  const placed: RecordedCard[] = [];
  const said: string[] = [];
  const counted: string[] = [];
  const failures = { handler: 0, ingest: 0 };
  const deps: DeliveryDeps = {
    journal: {
      all: async () => [...journal.values()],
      put: async (e) => { steps.push(`journal ${e.stage} ${e.format}${e.hash ? ' ' + e.hash : ''}`); journal.set(e.id, e); },
      remove: async (id) => { steps.push('journal remove'); journal.delete(id); }
    },
    store: async () => ({
      exists: (ref) => stored.has(ref.hash),
      storedSize: () => 7,
      ingest: async (uri, format, beforeMove) => {
        if (failures.ingest > 0) { failures.ingest--; throw new Error('disk'); }
        const ref = { hash: `h-${uri}`, format };
        await beforeMove(ref, 10);
        steps.push(`store ${uri}`);
        stored.add(ref.hash);
        return { ref, size: 10 };
      }
    }),
    target: () => target,
    encodeAac: async (wav) => { steps.push(`encode ${wav}`); return wav.replace('.wav', '.m4a'); },
    encodeFailed: () => { steps.push('encode failed'); },
    readBars: async () => [1, 2],
    readSound: async () => null,
    rememberBars: () => {},
    rememberSound: () => {},
    deleteFile: (uri) => { steps.push(`delete ${uri}`); },
    handler: async (card) => {
      if (failures.handler > 0) { failures.handler--; throw new Error('fold'); }
      steps.push(`placed ${card.ref.hash}`);
      placed.push(card);
    },
    count: (c) => { counted.push(c); },
    fail: () => { said.push('save failed'); return 'save failed'; },
    sayAgain: (s) => { said.push(`again: ${s}`); },
    ...over
  };
  return { deps, steps, journal, stored, placed, said, counted, failures };
}

const take = (over: Partial<PendingFile> = {}): PendingFile =>
  ({ id: 'take-1', uri: 'file:///rec/a.wav', format: 'wav', durationMs: 1200.4, ...over });

describe('saving a finished recording (LAN-415)', () => {
  it('journals the file before it changes, stores it, places it, and only then drops the journal entry', async () => {
    const w = world();
    expect(await deliverRecording(take(), w.deps)).toBe(true);
    expect(w.steps).toEqual([
      'journal recorded wav',
      'encode file:///rec/a.wav',
      'journal recorded m4a',
      'delete file:///rec/a.wav',
      'journal recorded m4a h-file:///rec/a.m4a',
      'store file:///rec/a.m4a',
      'journal ingested m4a h-file:///rec/a.m4a',
      'placed h-file:///rec/a.m4a',
      'journal remove'
    ]);
    expect(w.placed).toEqual([{ id: 'take-1', ref: { hash: 'h-file:///rec/a.m4a', format: 'm4a' }, size: 10, durationMs: 1200 }]);
    expect(w.journal.size).toBe(0);
    expect(w.counted).toEqual(['takes', 'takeMs']);
  });

  it('keeps a file the screen failed to place, and Retry places the same stored file without storing it again', async () => {
    const w = world();
    w.failures.handler = 1;
    const file = take();
    expect(await deliverRecording(file, w.deps)).toBe(false);
    expect(w.placed).toEqual([]);
    expect(w.journal.get('take-1')).toMatchObject({ stage: 'ingested', hash: 'h-file:///rec/a.m4a', target });
    expect(w.said).toEqual(['save failed']);

    w.steps.length = 0;
    expect(await deliverRecording(file, w.deps)).toBe(true);
    expect(w.steps).toEqual(['journal ingested m4a h-file:///rec/a.m4a', 'placed h-file:///rec/a.m4a', 'journal remove']);
    expect(w.placed).toHaveLength(1);
    expect(w.journal.size).toBe(0);
  });

  it('keeps the file and its journal entry when storing fails, and Retry stores and places it once', async () => {
    const w = world();
    w.failures.ingest = 1;
    const file = take();
    expect(await deliverRecording(file, w.deps)).toBe(false);
    expect(file.card).toBeUndefined();
    expect(w.journal.get('take-1')).toMatchObject({ stage: 'recorded', uri: 'file:///rec/a.m4a', format: 'm4a' });

    expect(await deliverRecording(file, w.deps)).toBe(true);
    expect(w.steps.filter((s) => s.startsWith('store '))).toEqual(['store file:///rec/a.m4a']);
    expect(w.steps.filter((s) => s.startsWith('encode '))).toEqual(['encode file:///rec/a.wav']);
    expect(w.placed).toHaveLength(1);
    expect(w.journal.size).toBe(0);
  });

  it('says a save that fails again on Retry again, without counting or reporting it a second time', async () => {
    const w = world();
    w.failures.handler = 2;
    const file = take();
    expect(await deliverRecording(file, w.deps)).toBe(false);
    expect(await deliverRecording(file, w.deps)).toBe(false);
    expect(w.said).toEqual(['save failed', 'again: save failed']);
    expect(w.journal.get('take-1')?.stage).toBe('ingested');
    expect(await deliverRecording(file, w.deps)).toBe(true);
    expect(w.placed).toHaveLength(1);
  });

  it('uses a file a restart already stored, without storing it again', async () => {
    const w = world();
    w.stored.add('h-old');
    await w.deps.journal.put({ id: 'take-1', uri: 'file:///rec/a.m4a', format: 'm4a', durationMs: 1200, stage: 'recorded', hash: 'h-old', size: 9, target });
    w.steps.length = 0;
    expect(await deliverRecording(take({ uri: 'file:///rec/a.m4a', format: 'm4a' }), w.deps)).toBe(true);
    expect(w.steps).toEqual(['journal ingested m4a h-old', 'placed h-old', 'journal remove']);
    expect(w.placed[0]).toMatchObject({ ref: { hash: 'h-old', format: 'm4a' }, size: 9 });
  });

  it('keeps the WAV when encoding fails, and still stores and places it', async () => {
    const w = world({ encodeAac: async () => { throw new Error('encoder'); } });
    expect(await deliverRecording(take(), w.deps)).toBe(true);
    expect(w.steps).not.toContain('delete file:///rec/a.wav');
    expect(w.placed[0]?.ref).toEqual({ hash: 'h-file:///rec/a.wav', format: 'wav' });
    expect(w.counted).toEqual(['encodeFail', 'wavKept', 'takes', 'takeMs']);
  });

  it('stores a browser\'s file as it came, with no encoding', async () => {
    const w = world({ encodeAac: undefined });
    expect(await deliverRecording(take(), w.deps)).toBe(true);
    expect(w.steps.some((s) => s.startsWith('encode') || s.startsWith('delete'))).toBe(false);
    expect(w.placed[0]?.ref.format).toBe('wav');
  });
});

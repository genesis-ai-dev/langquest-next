/**
 * Saving one finished recording (pure: everything it touches comes in as
 * `DeliveryDeps`). useRecorder's queue runs it for each take or session part,
 * and again for each file kept for Retry (LAN-415).
 *
 * The order is what keeps a recording safe: the file is in the journal before
 * anything changes it; a phone's AAC copy is named in the journal before the
 * WAV goes; the store names the stored file in the journal before it moves it;
 * the entry reaches `ingested` before the screen's handler is told; and only
 * once the handler returns does the entry go. A failure at any step keeps the
 * entry and the file (the next launch finishes it, recordingJournalModel.ts),
 * and keeps the stored card on the file, so Retry hands the same file over
 * again and never stores it twice.
 */
import type { AudioCounter } from '@langquest-next/sync';
import type { RecordingFile } from '../sync/blobs';
import type { PartSound } from '../audio/loudnessModel';
import type { JournalEntry, JournalTarget } from './recordingJournalModel';

export interface RecordedCard {
  /** Stable id chosen before any save step; the handler's recordingId is this id named for whoever is signed in. */
  id: string;
  ref: RecordingFile;
  durationMs: number;
  size: number;
}

export interface PendingFile {
  id: string;
  uri: string;
  format: 'wav' | 'm4a';
  durationMs: number;
  /** Its bars, when the session's levels gave them (barsFromLevels); otherwise they are read from the WAV. */
  bars?: number[] | null;
  card?: RecordedCard;
  /** What its first failed save said: a retry that fails again says it again, and is neither counted nor reported a second time. */
  failed?: string;
}

export interface DeliveryDeps {
  journal: {
    all(): Promise<readonly JournalEntry[]>;
    put(entry: JournalEntry): Promise<void>;
    remove(id: string): Promise<void>;
  };
  /** The phone's file store, opened when a file must be stored: a store that will not open is a failed save. */
  store: () => Promise<{
    exists(ref: RecordingFile): boolean;
    storedSize(ref: RecordingFile): number;
    ingest(uri: string, format: 'wav' | 'm4a', beforeMove: (ref: RecordingFile, size: number) => Promise<void>): Promise<{ ref: RecordingFile; size: number }>;
  }>;
  /** The passage the card belongs to now, read at each step. */
  target: () => JournalTarget | undefined;
  /** A phone keeps AAC, about a fifth of the WAV (decisions.md 106): answers the AAC file's uri. Absent on the web. */
  encodeAac?: (wavUri: string) => Promise<string>;
  /** An encode that failed: the WAV is kept as it is. */
  encodeFailed: (e: unknown) => void;
  readBars: (wavUri: string) => Promise<number[] | null>;
  readSound: (wavUri: string) => Promise<PartSound | null>;
  rememberBars: (hash: string, bars: number[]) => void;
  rememberSound: (hash: string, sound: PartSound) => void;
  deleteFile: (uri: string) => void;
  /** The screen's handler: the card is placed (an event is written). */
  handler: (card: RecordedCard) => void | Promise<void>;
  count: (counter: AudioCounter, by?: number) => void;
  /** Say, count and report a failed save; answers what it said. */
  fail: (e: unknown) => string;
  /** Say again what a save that failed before said. */
  sayAgain: (said: string) => void;
}

/**
 * Save `file` and hand it to the handler. Answers true once it is placed and
 * its journal entry is gone; false when a step failed, and the file is then
 * kept for Retry (pass the same object again).
 */
export async function deliverRecording(file: PendingFile, deps: DeliveryDeps): Promise<boolean> {
  const { journal } = deps;
  const entry = (): JournalEntry => ({ id: file.id, uri: file.uri, format: file.format,
    durationMs: Math.round(file.durationMs), stage: 'recorded', target: deps.target() });
  try {
    if (!file.card) {
      const store = await deps.store();
      const previous = (await journal.all()).find((e) => e.id === file.id);
      if (previous?.hash && store.exists({ hash: previous.hash, format: file.format })) {
        file.card = { id: file.id, ref: { hash: previous.hash, format: file.format },
          size: previous.size ?? store.storedSize({ hash: previous.hash, format: file.format }),
          durationMs: entry().durationMs };
      } else {
        let wavKept = false;
        await journal.put(previous ?? entry());
        // Its bars for the list of parts: a session's part brings them from the levels it showed; a
        // take, or a part found again after a restart, reads them from the WAV before a phone encodes it (barsStore.ts).
        const bars = file.bars ?? (file.format === 'wav' ? await deps.readBars(file.uri).catch(() => null) : null);
        // Its loudness and the room between its words, read from the WAV while a phone encodes it (loudnessStore.ts, decision 181).
        const measuring = file.format === 'wav' ? deps.readSound(file.uri).catch(() => null) : Promise.resolve(null);
        // The journal names the AAC copy before the WAV goes, so a restart
        // finds one of them; if encoding fails, the WAV is kept as it is.
        if (deps.encodeAac && file.format === 'wav') {
          try {
            const wav = file.uri;
            file.uri = await deps.encodeAac(wav);
            file.format = 'm4a';
            await journal.put(entry());
            await measuring;
            deps.deleteFile(wav);
          } catch (e) {
            deps.encodeFailed(e);
            deps.count('encodeFail');
            wavKept = true;
          }
        }
        const { ref, size } = await store.ingest(file.uri, file.format, (ref, size) =>
          journal.put({ ...entry(), hash: ref.hash, size }));
        if (wavKept) deps.count('wavKept');
        if (bars) deps.rememberBars(ref.hash, bars);
        const sound = await measuring;
        if (sound) deps.rememberSound(ref.hash, sound);
        file.card = { id: file.id, ref, size, durationMs: entry().durationMs };
      }
    }
    await journal.put({ ...entry(), stage: 'ingested', hash: file.card.ref.hash, size: file.card.size });
    await deps.handler(file.card);
    deps.count('takes');
    deps.count('takeMs', file.card.durationMs);
    await journal.remove(file.id);
    return true;
  } catch (e) {
    // One take that will not save is one failure, however often Retry is tapped.
    if (file.failed) deps.sayAgain(file.failed);
    else file.failed = deps.fail(e);
    return false;
  }
}

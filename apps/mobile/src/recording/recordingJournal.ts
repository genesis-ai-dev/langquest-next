import { getStore } from '../storage/store';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { registerDeviceProbe } from '../diagnostics/diagnostics';
import {
  journalCounts, parseJournal, removeEntry, resumeEntries, upsertEntry,
  waitingInDraft, type JournalEntry, type ResumeDeps, type ResumeResult
} from './recordingJournalModel';
import { deleteQuietly } from './deleteQuietly';
import { onDraftCleared } from '../drafts/clearedDrafts';
import { noteExpected } from '../diagnostics/report';

/**
 * SQLite-backed recording journal (PLAN.md section 14 spirit: derived work
 * lists everywhere else, but a recording that has not reached the log yet
 * exists nowhere else, so this is the one place it is written down).
 * Changes serialize before reading and commit atomically.
 */
const FILE_NAME = 'recording-journal.json';
/**
 * Room this list can always have on a phone (LAN-686). A phone that fills
 * while someone speaks stops the recorder, and the last part is written down
 * only then: a list that had no room for it left the part out, and the next
 * launch deleted its sound with the session's. So a file this big waits
 * beside the list, goes when the list cannot be written, and is made again
 * once the phone has room.
 */
const SPARE_NAME = 'recording-journal.spare';
const SPARE_BYTES = 1 << 20;
/** The file is made only on a phone that has this much free: it must not be what fills the phone. */
const SPARE_WHEN_FREE = 50 * SPARE_BYTES;

/**
 * Is a recorder's file still on disk? On the web a recording's blob: URL does
 * not outlive the page. Once ingested its bytes are in the browser's files
 * (blobs.ts) and it resumes by hash; before that, a reload loses it.
 */
export function recorderFileExists(uri: string): boolean {
  if (Platform.OS === 'web') return false;
  try { return new File(uri).exists; } catch { return false; }
}

export class RecordingJournal {
  // The legacy file to import; the web never had one.
  private readonly file = Platform.OS === 'web' ? null : new File(Paths.document, FILE_NAME);
  private entries: JournalEntry[] | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private loading: Promise<JournalEntry[]> | undefined;
  private readonly spare = Platform.OS === 'web' ? null : new File(Paths.document, SPARE_NAME);
  /** Entries the last pass for their language could not finish; they stay for the next. */
  private readonly failedIds = new Set<string>();

  private async load(): Promise<JournalEntry[]> {
    if (this.entries) return this.entries;
    return this.loading ??= this.readInitial().catch((error) => {
      this.loading = undefined;
      throw error;
    });
  }

  private async readInitial(): Promise<JournalEntry[]> {
    const store = await getStore();
    const saved = await store.meta(FILE_NAME);
    // Import the legacy file once. SQLite commits journal changes atomically.
    const raw = saved ?? (this.file?.exists ? await this.file.text() : undefined);
    if (raw) JSON.parse(raw); // Never silently erase a damaged journal.
    const entries = parseJournal(raw);
    if (saved === undefined) await this.write(entries);
    this.entries = entries;
    this.keepSpare();
    return entries;
  }

  /** On a phone with no room for it, once more in the room of the spare file. */
  private async write(entries: JournalEntry[]): Promise<void> {
    const store = await getStore();
    const text = JSON.stringify(entries);
    try { await store.setMeta(FILE_NAME, text); }
    catch (e) {
      if (!this.giveSpare()) throw e;
      await store.setMeta(FILE_NAME, text);
    }
  }

  private giveSpare(): boolean {
    try {
      if (!this.spare?.exists) return false;
      this.spare.delete();
      return true;
    } catch { return false; }
  }

  private keepSpare(): void {
    const { spare } = this;
    if (!spare) return;
    try {
      if (spare.exists || Paths.availableDiskSpace < SPARE_WHEN_FREE) return;
      spare.writeSync(new Uint8Array(SPARE_BYTES));
    } catch (e) {
      noteExpected('recording journal: spare room', e);
      deleteQuietly(spare.uri);
    }
  }

  private change(update: (entries: JournalEntry[]) => JournalEntry[]): Promise<void> {
    const run = this.chain.then(async () => {
      const next = update(await this.load());
      await this.write(next);
      this.entries = next;
      this.keepSpare();
    });
    this.chain = run.catch(() => {});
    return run;
  }

  async all(): Promise<readonly JournalEntry[]> {
    await this.chain;
    return this.load();
  }

  put(entry: JournalEntry): Promise<void> {
    return this.change((entries) => upsertEntry(entries, entry));
  }

  remove(id: string): Promise<void> {
    this.failedIds.delete(id);
    return this.change((entries) => removeEntry(entries, id));
  }

  /** Takes waiting to be saved, and those a recovery could not save, for field diagnostics. */
  async counts(): Promise<{ journalPending: number; journalFailed: number }> {
    return journalCounts(await this.all(), this.failedIds);
  }

  /**
   * Finish unfinished saves for one language; entries that succeed or are
   * unrecoverable leave the journal. The caller notes each failure for field
   * diagnostics (useLanguage.ts); the journal counts those still waiting.
   */
  async resume(language: { orgId: string; languageId: string },
    deps: Omit<ResumeDeps, 'save' | 'fileExists'> & { deleteChunk?: (uri: string) => void }): Promise<ResumeResult> {
    // A session still open on this screen is not interrupted: its parts are cut when it is left (useRecorder).
    const entries = (await this.all()).filter((e) => !liveParts.has(e.id));
    const chunks = new Set(entries.flatMap((e) => (e.range ? [e.uri] : [])));
    const { deleteChunk, ...rest } = deps;
    const result = await resumeEntries([...entries], language, {
      ...rest,
      fileExists: recorderFileExists,
      save: (entry) => this.put(entry)
    });
    for (const { id } of result.failed) this.failedIds.add(id);
    for (const id of [...result.resumed, ...result.dropped]) await this.remove(id);
    for (const uri of await this.finishedChunks(chunks)) deleteChunk?.(uri);
    return result;
  }

  /** Of these session chunks, those whose parts are all cut: they are no longer needed. */
  async finishedChunks(chunks: ReadonlySet<string>): Promise<string[]> {
    const still = new Set((await this.all()).flatMap((e) => (e.range ? [e.uri] : [])));
    return [...chunks].filter((uri) => !still.has(uri));
  }
}

/** Parts of a recording session open right now: theirs is not an interrupted save, so recovery leaves them. */
export const liveParts = new Set<string>();

/** Recordings of a place (JournalPlace) that a recorder on screen is saving or offers to retry: no other takes them back. */
export const heldTakes = new Set<string>();

let journal: RecordingJournal | undefined;
export function getRecordingJournal(): RecordingJournal {
  if (!journal) {
    const created = new RecordingJournal();
    journal = created;
    registerDeviceProbe('recordingJournal', () => created.counts());
  }
  return journal;
}

/** Recordings that wait and that nobody needs any more: they leave the journal, and a phone lets their files go. Never throws. */
export async function forgetTakes(which: (entries: readonly JournalEntry[]) => readonly JournalEntry[]): Promise<void> {
  try {
    const journal = getRecordingJournal();
    for (const e of which(await journal.all())) {
      await journal.remove(e.id);
      // A session's chunk may hold other parts (finishedChunks).
      if (Platform.OS !== 'web' && !e.range) deleteQuietly(e.uri);
    }
  } catch (e) { noteExpected('recording recovery', e); }
}

/** A draft was finished, or dropped on purpose: a voice note that never got into it is not for the next one there. */
export function forgetNotesOf(draftKey: string): Promise<void> {
  return forgetTakes((entries) => waitingInDraft(entries, draftKey));
}
onDraftCleared(forgetNotesOf);

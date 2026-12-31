/**
 * Recording journal (pure). One entry per recorded file from the moment the
 * native recorder hands it over until its RecordingAdded event is durable.
 * The stage says how far the save got, so a restart can resume it:
 *
 *   recorded  -> file sits in staging under `uri`; not yet content-addressed
 *                (with `range`: a part of a recording session, still in its
 *                session chunk at `uri`, from `range.fromMs` to `range.toMs`;
 *                it is cut from the chunk first, LAN-82)
 *   ingested  -> file is in the blob store as `hash`; event not yet appended
 *
 * `id` is chosen when the entry is created and names nobody. The event's
 * recordingId is this id named for whoever is signed in when it is written
 * (core `newCommandId`), and this phone may be someone else's by then. Resuming
 * after a crash between "event written" and "entry removed" appends nothing
 * twice: the fold already has it, under whichever name.
 */
/** Where the recording goes: the language's stream, and the passage in it. */
export interface JournalTarget {
  orgId: string;
  languageId: string;
  unitId: string;
}

/**
 * Where a recording that is not on the record yet belongs (decision 30): a
 * back translation's draft on this phone, or a voice note in a draft
 * (`noteKeyOf`), by its key, which names the person making it. Its screen
 * takes the recording back when it opens (useWaitingTakes.ts); no language's
 * recovery does.
 */
export interface JournalPlace {
  key: string;
  /** The version it was made from, or said about. */
  takeId?: string;
  /** A back translation's: the moment in that version where the part it is about starts (core Card). */
  atMs?: number;
}

/** The key of one voice note in a draft: a review holds several (its answers, what should change). */
export function noteKeyOf(draftKey: string, note: string): string {
  return `${draftKey}#${note}`;
}

export interface JournalEntry {
  id: string;
  uri: string;
  format: 'wav' | 'm4a';
  durationMs: number;
  stage: 'recorded' | 'ingested';
  hash?: string;
  size?: number;
  /** Absent for recordings the user still has to place (key terms). */
  target?: JournalTarget;
  /** The draft it belongs to, for a recording with no `target`. */
  place?: JournalPlace;
  /** A session's part not yet cut from its chunk (`uri`): where its box was when last saved. */
  range?: { fromMs: number; toMs: number };
}

export function parseJournal(text: string | undefined): JournalEntry[] {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as unknown;
    return Array.isArray(parsed) ? (parsed as JournalEntry[]).filter((e) => e && typeof e.id === 'string') : [];
  } catch {
    return [];
  }
}

export function upsertEntry(entries: JournalEntry[], entry: JournalEntry): JournalEntry[] {
  const i = entries.findIndex((e) => e.id === entry.id);
  if (i < 0) return [...entries, entry];
  const next = entries.slice();
  next[i] = entry;
  return next;
}

export function removeEntry(entries: JournalEntry[], id: string): JournalEntry[] {
  return entries.filter((e) => e.id !== id);
}

/** The recordings that wait for one place, in the order they were made; with `takeId`, only those about that version. */
export function waitingAt(entries: readonly JournalEntry[], key: string, takeId?: string): JournalEntry[] {
  return entries.filter((e) => !e.target && e.place?.key === key && (takeId === undefined || e.place.takeId === takeId));
}

/** The recordings that wait for any voice note of a draft. */
export function waitingInDraft(entries: readonly JournalEntry[], draftKey: string): JournalEntry[] {
  return entries.filter((e) => !e.target && !!e.place?.key.startsWith(noteKeyOf(draftKey, '')));
}

/**
 * What the journal holds, for field diagnostics (the `device` record):
 * takes written down but not yet saved as events, and of them the ones the
 * last pass for their language could not finish. Counts only.
 */
export function journalCounts(entries: readonly JournalEntry[], failedIds: ReadonlySet<string>): { journalPending: number; journalFailed: number } {
  return { journalPending: entries.length, journalFailed: entries.filter((e) => failedIds.has(e.id)).length };
}

export interface ResumeDeps {
  /** Is the staging file (stage `recorded`) still on disk? */
  fileExists: (uri: string) => boolean;
  /** Cut a session's part from its chunk: a new staging file. */
  cut?: (uri: string, fromMs: number, toMs: number) => Promise<string>;
  /** Persist the destination through beforeMove before relocating the file. */
  ingest: (uri: string, format: JournalEntry['format'], beforeMove: (hash: string, size: number) => Promise<void>) => Promise<{ hash: string; size: number }>;
  blobExists: (hash: string, format: JournalEntry['format']) => boolean;
  /** Has the fold already got this recording? A language kept on disk looks there too (decisions.md 143). */
  hasRecording: (id: string, unitId: string) => boolean | Promise<boolean>;
  /** Append RecordingAdded for a fully ingested entry. */
  append: (entry: JournalEntry & { hash: string; target: JournalTarget }) => Promise<void>;
  /** Persist a partial step so a second interruption resumes from here. */
  save: (entry: JournalEntry) => Promise<void>;
}

export interface ResumeResult {
  resumed: string[];
  /** Reserved for explicit discards; missing audio stays in failed. */
  dropped: string[];
  /** Entries that failed this pass and stay in the journal for the next one. */
  failed: { id: string; error: string }[];
}

/**
 * Finish every unfinished save for one language. Idempotent: every step
 * checks what already happened before doing it again.
 */
export async function resumeEntries(
  entries: JournalEntry[],
  language: { orgId: string; languageId: string },
  deps: ResumeDeps
): Promise<ResumeResult> {
  const result: ResumeResult = { resumed: [], dropped: [], failed: [] };
  for (const original of entries) {
    const t = original.target;
    if (!t || t.orgId !== language.orgId || t.languageId !== language.languageId) continue;
    let entry = original;
    try {
      if (await deps.hasRecording(entry.id, t.unitId)) {
        result.resumed.push(entry.id);
        continue;
      }
      if (entry.stage === 'recorded') {
        if (entry.hash && deps.blobExists(entry.hash, entry.format)) {
          entry = { ...entry, stage: 'ingested' };
        } else {
          if (!deps.fileExists(entry.uri)) {
            throw new Error('Recording file is missing; keep the journal for recovery.');
          }
          // A part of a session the app never left (it was closed or crashed): its box as last saved.
          if (entry.range) {
            if (!deps.cut) throw new Error('A session part cannot be cut here; keep the journal for recovery.');
            const { range, ...rest } = entry;
            entry = { ...rest, uri: await deps.cut(entry.uri, range.fromMs, range.toMs) };
            await deps.save(entry);
          }
          const { hash, size } = await deps.ingest(entry.uri, entry.format,
            (hash, size) => deps.save({ ...entry, hash, size }));
          entry = { ...entry, stage: 'ingested', hash, size };
        }
        await deps.save(entry);
      }
      if (!entry.hash || !deps.blobExists(entry.hash, entry.format)) {
        throw new Error('Recorded audio is unavailable; keep the journal for recovery.');
      }
      if (!(await deps.hasRecording(entry.id, t.unitId))) await deps.append({ ...entry, hash: entry.hash, target: t });
      result.resumed.push(entry.id);
    } catch (err) {
      result.failed.push({ id: entry.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}

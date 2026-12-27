import { isHash } from '@langquest-next/core';
import type { EventStore } from './types';

/**
 * The recordings of a language still to upload, as its session last listed them (docs/backups.md).
 * A phone syncs only the language it has open, so what was recorded in another waits here until
 * that language is next opened: a backup reads these lists to hold every language's recordings,
 * with no session open (`unsentFilesHere`, backupContents.ts). The session writes its own language's
 * list each time it changes, as it does the count beside it (`filesWaitingKey`), and keeps what
 * was listed before and it cannot name yet.
 *
 * A list of thousands is kept in parts, by the first two characters of a file's hash, and only the
 * parts that changed are written: written whole, a pile of 50,000 put 3.7 MB on the phone's disk
 * for every file that went up (docs/decisions/2026-12-26-a-pile-of-uploads-costs-the-same-for-each-file.md).
 * Its own key then holds `IN_PARTS`, which a build that knows no parts cannot read as a list, so it
 * works the list out from the phone's tables, as it does for one that does not read.
 */
export const UNSENT_FILES = 'files-unsent:';
export const unsentFilesKey = (orgId: string, languageId: string) => `${UNSENT_FILES}${orgId}/${languageId}`;
/** Where a list kept in parts has them: this and the part's two characters. */
const partsKey = (key: string) => `files-unsent-part:${key.slice(UNSENT_FILES.length)}#`;
const IN_PARTS = '{"parts":2}';
/** The longest list kept whole. */
const WHOLE_MAX = 256;

export interface UnsentFile { hash: string; format: string }

export const unsentFilesText = (refs: readonly UnsentFile[]): string => JSON.stringify(refs.map((r) => [r.hash, r.format]));

/** A list as written above; null for text this build cannot read. */
function listOf(text: string): UnsentFile[] | null {
  try {
    const rows = JSON.parse(text) as unknown;
    if (!Array.isArray(rows)) return null;
    return rows.flatMap((r) => (Array.isArray(r) && isHash(r[0]) && typeof r[1] === 'string' ? [{ hash: r[0], format: r[1] }] : []));
  } catch {
    return null;
  }
}

/** The list a language's own key says, with its parts where it is kept in parts; null for one this build cannot read. */
export async function readUnsentFiles(store: Pick<EventStore, 'metaUnder'>, key: string, text: string): Promise<UnsentFile[] | null> {
  if (text !== IN_PARTS) return listOf(text);
  const out: UnsentFile[] = [];
  for (const part of (await store.metaUnder(partsKey(key))).values()) {
    if (part === '') continue;
    const files = listOf(part);
    if (!files) return null;
    for (const f of files) out.push(f);
  }
  return out;
}

/** One language's list as its session keeps it: read once, then written part by part as it changes. */
export class UnsentList {
  private readonly key: string;
  private files: readonly UnsentFile[] | null = null;
  /** What this session last wrote: the whole list's text, or each part's. Null until it wrote, when what is there may be an older one's. */
  private whole: string | null = null;
  private parts: Map<string, string> | null = null;

  constructor(private readonly store: Pick<EventStore, 'meta' | 'metaUnder' | 'commit'>, orgId: string, languageId: string) {
    this.key = unsentFilesKey(orgId, languageId);
  }

  /** The list was written outside the session (a restore): read it, and write it, afresh. */
  forget(): void {
    this.files = this.whole = this.parts = null;
  }

  async read(): Promise<readonly UnsentFile[]> {
    return (this.files ??= (await readUnsentFiles(this.store, this.key, (await this.store.meta(this.key)) ?? '')) ?? []);
  }

  async write(files: readonly UnsentFile[]): Promise<void> {
    const meta: Record<string, string> = {};
    const before = this.parts;
    let whole: string | null = null;
    let parts: Map<string, string> | null = null;
    if (files.length <= WHOLE_MAX) {
      whole = unsentFilesText(files);
      if (whole !== this.whole) meta[this.key] = whole;
      for (const part of before?.keys() ?? []) meta[partsKey(this.key) + part] = '';
    } else {
      const byPart = new Map<string, UnsentFile[]>();
      for (const f of files) {
        const part = f.hash.slice(0, 2);
        const list = byPart.get(part);
        if (list) list.push(f);
        else byPart.set(part, [f]);
      }
      parts = new Map([...byPart].map(([part, list]) => [part, unsentFilesText(list)]));
      for (const [part, text] of parts) if (before?.get(part) !== text) meta[partsKey(this.key) + part] = text;
      // A part with none left; the first time, those an earlier session left too.
      const old = before?.keys() ?? (await this.store.metaUnder(partsKey(this.key))).keys();
      for (const part of old) if (!parts.has(part)) meta[partsKey(this.key) + part] = '';
      if (!before) meta[this.key] = IN_PARTS;
    }
    // One write, so a list is never half an old one.
    if (Object.keys(meta).length > 0) await this.store.commit({ meta });
    this.files = files;
    this.whole = whole;
    this.parts = parts;
  }
}

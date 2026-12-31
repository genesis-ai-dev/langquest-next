// Each kept passage's Bible text, as its download counts it beside its
// recordings and its Bible audio (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md):
// of a library Bible, the document of the passage's book, which is its text;
// of a Bible from Bible Brain, the passage's chapters. sources/offline.ts
// works out which each passage wants and which are on this device, and the
// text read ahead (helps/helpsAhead.ts) says which could not come;
// offlineText.ts folds them into a passage's counts. Nothing here reads
// storage or the network.

export interface BibleTextState {
  /** Per passage, the keys of the Bible text it wants (sources/offlineModel.ts `textWantsByUnit`). */
  wanted: ReadonlyMap<string, readonly string[]>;
  /** Passages whose wants are worked out. Of the others the device cannot say their Bible text is here. */
  known: ReadonlySet<string>;
  /** Keys on this device. */
  here: ReadonlySet<string>;
  /**
   * Keys that cannot come now: Bible Brain's text offline, which no teammate's phone may hand on, as its audio
   * (docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md), or with no service to
   * send it. Worked out by each pass.
   */
  unavailable: ReadonlySet<string>;
  /** Keys whose reading failed this run, for a reason a connection will not mend: until one comes after all. */
  failed: ReadonlySet<string>;
  /** Keys being read now, or waiting their turn in this pass (helps/helpsAhead.ts): their passages are downloading. */
  coming: ReadonlySet<string>;
}

const EMPTY: BibleTextState = { wanted: new Map(), known: new Set(), here: new Set(), unavailable: new Set(), failed: new Set(), coming: new Set() };
let current: BibleTextState = EMPTY;

/** As for reference audio (referenceCounts.ts `REFERENCE_NEWS_MS`): the first news after a quiet spell at once, the rest at most this often. */
export const BIBLE_TEXT_NEWS_MS = 500;
const listeners = new Set<() => void>();
let revision = 0;
let lastNews = -BIBLE_TEXT_NEWS_MS;
let newsTimer: ReturnType<typeof setTimeout> | null = null;
const tell = () => { lastNews = Date.now(); revision++; for (const l of listeners) l(); };
function changed(): void {
  if (newsTimer) return;
  const wait = BIBLE_TEXT_NEWS_MS - (Date.now() - lastNews);
  if (wait <= 0) tell();
  else newsTimer = setTimeout(() => { newsTimer = null; tell(); }, wait);
}

/** What the pass has learned: the parts it names replace those it had. */
export function publishBibleText(next: Partial<BibleTextState>): void {
  current = { ...current, ...next };
  changed();
}

/** Some of the text arrived: on this device, and no longer coming or failed. */
export function bibleTextArrived(keys: Iterable<string>): void {
  const here = new Set(current.here);
  const failed = new Set(current.failed);
  const coming = new Set(current.coming);
  let news = false;
  for (const key of keys) {
    if (!here.has(key)) { here.add(key); news = true; }
    if (coming.delete(key)) news = true;
    failed.delete(key);
  }
  if (news) publishBibleText({ here, failed, coming });
}

/** Reading this text failed, and a connection will not mend it: it cannot come now. */
export function bibleTextFailed(key: string): void {
  if (current.failed.has(key)) return;
  const coming = new Set(current.coming);
  coming.delete(key);
  publishBibleText({ failed: new Set(current.failed).add(key), coming });
}

/** The text a pass is about to read, or none once it stops. */
export function bibleTextComes(keys: Iterable<string>): void {
  const coming = new Set(keys);
  if (coming.size === 0 && current.coming.size === 0) return;
  publishBibleText({ coming });
}

/** Back to knowing nothing, as when another language opens. */
export function forgetBibleText(): void {
  publishBibleText(EMPTY);
}

export function bibleTextState(): BibleTextState {
  return current;
}

/**
 * How much of a passage's Bible text is on this device, or of several passages' together, where a book's one document,
 * the text of each of its passages, counts once: `total` leaves out what cannot come now, which `unavailable` counts.
 */
export function bibleTextCounts(units: string | readonly string[]): { here: number; total: number; unavailable: number } {
  let all = 0;
  let here = 0;
  let unavailable = 0;
  const keys = typeof units === 'string' ? current.wanted.get(units) ?? [] : new Set(units.flatMap((u) => current.wanted.get(u) ?? []));
  for (const key of keys) {
    all++;
    if (current.here.has(key)) here++;
    else if (current.unavailable.has(key) || current.failed.has(key)) unavailable++;
  }
  return { here, total: all - unavailable, unavailable };
}

/** Have this passage's wants been worked out, so that `bibleTextCounts` is the whole answer? */
export function bibleTextKnown(unitId: string): boolean {
  return current.known.has(unitId);
}

/** Is some of this passage's Bible text coming down now? */
export function bibleTextComing(unitId: string): boolean {
  return current.coming.size > 0 && (current.wanted.get(unitId) ?? []).some((key) => current.coming.has(key));
}

/** How much Bible text is coming down now, for every kept passage (syncStanding.ts `downloadsNow`). */
export function bibleTextComingCount(): number {
  return current.coming.size;
}

/** Bumped as news is told, for `useSyncExternalStore`. */
export function bibleTextRevision(): number {
  return revision;
}

export function onBibleText(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
